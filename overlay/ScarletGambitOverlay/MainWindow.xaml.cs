using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using ScarletGambitOverlay.Engine;
using ScarletGambitOverlay.Models;
using ScarletGambitOverlay.Vision;

namespace ScarletGambitOverlay;

public partial class MainWindow : Window
{
    private readonly SGDataset _dataset;
    private readonly ScarletGambitEngine _engine;
    private readonly ScreenAnalyzer _analyzer;
    private ScanCalibration _calibration;

    private readonly SGRunState _state;
    private List<int> _heldWaxSeals = new();
    private int _detectedInformantSlots;
    private List<SGShopOffer> _shopOffers = new();
    private Dictionary<string, SGShopOffer> _prevShopOffers = new();
    private HashSet<string> _boughtThisShop = new();
    private int _shopRerollCost = 4;
    private Rect? _shopRerollBox;
    private string _autoPurchaseNote = "";
    private SGReorderSuggestion? _lastReorder;

    private IntPtr _hwnd;
    private HwndSource? _hwndSource;
    private bool _clickThrough = true;
    private bool _calibrating;
    private bool _autoScan = true;
    private bool _shopScan = true;
    private bool _isScanning;
    private bool _updatingInputs;
    private int _scanTickCount;
    private int _emptyHandStreak;
    private string _lastRenderSig = "";

    private Win32Native.RECT _trackedRect;
    private readonly DispatcherTimer _trackTimer;
    private readonly DispatcherTimer _scanTimer;

    // HUD Dragging state (when in Interactive Mode)
    private bool _draggingHud;
    private Point _hudDragStartMouse;
    private double _hudDragStartLeft;
    private double _hudDragStartTop;

    // Calibration boxes
    private readonly List<CalibrationBox> _calBoxes = new();

    public MainWindow()
    {
        InitializeComponent();

        _dataset = SGDataset.LoadEmbedded();
        _engine = new ScarletGambitEngine(_dataset);
        _analyzer = new ScreenAnalyzer(_dataset);
        _calibration = ScanCalibration.Load();

        _state = new SGRunState
        {
            CharacterId = 1,
            HandLevels = _engine.DefaultHandLevels(),
            HandsRemaining = 4,
            DiscardsRemaining = 4,
            Money = 10,
            TargetScore = 300,
        };

        PopulateInteractiveCombos();

        _trackTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(500) };
        _trackTimer.Tick += (_, _) => SyncToGameWindow();

        _scanTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(240) };
        _scanTimer.Tick += async (_, _) =>
        {
            if (_autoScan && !_calibrating && Visibility == Visibility.Visible)
                await TriggerScanAsync(isManual: false);
        };
    }

    private void PopulateInteractiveCombos()
    {
        CmbAddJoker.ItemsSource = _dataset.Jokers.OrderBy(j => j.Name).ToList();
        if (CmbAddJoker.Items.Count > 0) CmbAddJoker.SelectedIndex = 0;

        CmbSuit.ItemsSource = new[] { "1: Moon (☾)", "2: Rose (❀)", "3: Snowflake (❄)", "4: Feather (♣)" };
        CmbSuit.SelectedIndex = 0;

        CmbRank.ItemsSource = new[] { "A (1)", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J (11)", "Q (12)", "K (13)" };
        CmbRank.SelectedIndex = 0;

        CmbHandLevel.ItemsSource = _dataset.Hands.OrderBy(h => h.Priority).Select(h => $"{h.Type}:{h.Name}").ToList();
        if (CmbHandLevel.Items.Count > 0) CmbHandLevel.SelectedIndex = 0;
    }

    private void Window_Loaded(object sender, RoutedEventArgs e)
    {
        _hwnd = new WindowInteropHelper(this).Handle;
        _hwndSource = HwndSource.FromHwnd(_hwnd);
        _hwndSource?.AddHook(WndProc);

        // Note: We intentionally do NOT call ExcludeFromScreenCapture so the user can capture screenshots of the overlay.
        // Win32 BitBlt(SRCCOPY) without CAPTUREBLT already excludes layered overlay windows during our internal scan.

        // Register global hotkeys (F7, F8, F9, F10)
        Win32Native.RegisterHotKey(_hwnd, Win32Native.HOTKEY_CALIBRATE, Win32Native.MOD_NONE, Win32Native.VK_F7);
        Win32Native.RegisterHotKey(_hwnd, Win32Native.HOTKEY_CLICKTHROUGH, Win32Native.MOD_NONE, Win32Native.VK_F8);
        Win32Native.RegisterHotKey(_hwnd, Win32Native.HOTKEY_SCAN_NOW, Win32Native.MOD_NONE, Win32Native.VK_F9);
        Win32Native.RegisterHotKey(_hwnd, Win32Native.HOTKEY_TOGGLE_HIDE, Win32Native.MOD_NONE, Win32Native.VK_F10);

        ApplyClickThrough(true);
        SyncToGameWindow();

        // Restore saved HUD position (clamped safely inside viewport)
        Canvas.SetLeft(HudPanel, Math.Clamp(_calibration.HudX, 8, Math.Max(8, Width - 380)));
        Canvas.SetTop(HudPanel, Math.Clamp(_calibration.HudY, 8, Math.Max(8, Height - 120)));

        ScanStatusText.Text = $"Ready · {_analyzer.LoadedTemplateCount} embedded Silver Palace templates loaded";
        RecomputeAndRender();

        _trackTimer.Start();
        _scanTimer.Start();
    }

    private void Window_Closing(object? sender, System.ComponentModel.CancelEventArgs e)
    {
        _trackTimer.Stop();
        _scanTimer.Stop();
        if (_hwnd != IntPtr.Zero)
        {
            Win32Native.UnregisterHotKey(_hwnd, Win32Native.HOTKEY_CALIBRATE);
            Win32Native.UnregisterHotKey(_hwnd, Win32Native.HOTKEY_CLICKTHROUGH);
            Win32Native.UnregisterHotKey(_hwnd, Win32Native.HOTKEY_SCAN_NOW);
            Win32Native.UnregisterHotKey(_hwnd, Win32Native.HOTKEY_TOGGLE_HIDE);
        }
        _hwndSource?.RemoveHook(WndProc);
    }

    private IntPtr WndProc(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
    {
        if (msg == Win32Native.WM_HOTKEY)
        {
            int id = wParam.ToInt32();
            switch (id)
            {
                case Win32Native.HOTKEY_CALIBRATE:
                    ToggleCalibrationMode();
                    handled = true;
                    break;
                case Win32Native.HOTKEY_CLICKTHROUGH:
                    if (_calibrating) ExitCalibrationMode(save: false);
                    ApplyClickThrough(!_clickThrough);
                    handled = true;
                    break;
                case Win32Native.HOTKEY_SCAN_NOW:
                    _ = TriggerScanAsync(isManual: true);
                    handled = true;
                    break;
                case Win32Native.HOTKEY_TOGGLE_HIDE:
                    Visibility = Visibility == Visibility.Visible ? Visibility.Hidden : Visibility.Visible;
                    handled = true;
                    break;
            }
        }
        return IntPtr.Zero;
    }

    private (double ScaleX, double ScaleY) GetFromDeviceScale()
    {
        var source = PresentationSource.FromVisual(this);
        if (source?.CompositionTarget != null)
        {
            var m = source.CompositionTarget.TransformFromDevice;
            return (m.M11, m.M22);
        }
        return (1.0, 1.0);
    }

    private void SyncToGameWindow()
    {
        var (found, bounds, title) = Win32Native.FindSilverPalaceWindow();
        _trackedRect = bounds;

        var (sx, sy) = GetFromDeviceScale();
        double dipLeft = bounds.Left * sx;
        double dipTop = bounds.Top * sy;
        double dipW = Math.Max(400, bounds.Width * sx);
        double dipH = Math.Max(300, bounds.Height * sy);

        if (Math.Abs(Left - dipLeft) > 1 || Math.Abs(Top - dipTop) > 1 || Math.Abs(Width - dipW) > 1 || Math.Abs(Height - dipH) > 1)
        {
            Left = dipLeft;
            Top = dipTop;
            Width = dipW;
            Height = dipH;
        }

        TargetWindowText.Text = found
            ? $"Locked: {title} ({bounds.Width}×{bounds.Height})"
            : $"Primary Monitor ({bounds.Width}×{bounds.Height}) · Launch Silver Palace";
        StatusDot.Fill = found
            ? new SolidColorBrush(Color.FromRgb(16, 185, 129))
            : new SolidColorBrush(Color.FromRgb(245, 158, 11));
    }

    private void ApplyClickThrough(bool clickThrough)
    {
        _clickThrough = clickThrough;
        Win32Native.SetClickThrough(_hwnd, clickThrough);

        if (clickThrough)
        {
            ModeBadgeText.Text = "CLICK-THROUGH";
            ModeBadgeText.Foreground = new SolidColorBrush(Color.FromRgb(110, 231, 183));
            ModeBadge.Background = new SolidColorBrush(Color.FromArgb(40, 16, 185, 129));
            ModeBadge.BorderBrush = new SolidColorBrush(Color.FromArgb(100, 16, 185, 129));
            InteractiveDrawer.Visibility = Visibility.Collapsed;
            BtnToggleEdit.Visibility = Visibility.Collapsed;
            BtnQuit.Visibility = Visibility.Collapsed;
        }
        else
        {
            ModeBadgeText.Text = "INTERACTIVE";
            ModeBadgeText.Foreground = new SolidColorBrush(Color.FromRgb(247, 228, 166));
            ModeBadge.Background = new SolidColorBrush(Color.FromArgb(55, 212, 184, 118));
            ModeBadge.BorderBrush = new SolidColorBrush(Color.FromArgb(160, 212, 184, 118));
            InteractiveDrawer.Visibility = Visibility.Visible;
            BtnToggleEdit.Visibility = Visibility.Visible;
            BtnQuit.Visibility = Visibility.Visible;
            Activate();
        }
    }

    // ─── Screen Capture & Vision Scan ────────────────────────────────────────
    private async Task TriggerScanAsync(bool isManual)
    {
        if (_isScanning) return;
        _isScanning = true;
        if (isManual)
            ScanStatusText.Text = "Scanning game screen...";

        var rect = _trackedRect;
        var cal = _calibration;
        bool scanShop = _shopScan;
        _scanTickCount++;
        // Parallel HUD/Points OCR runs EVERY tick (~240ms!) so score updates ("You: 837"), Money, and Tooltips feel instant!
        bool scanInformants = isManual || (_scanTickCount % 2 == 1);
        bool scanHudOcr = true;

        try
        {
            ScanResult scan = await Task.Run(() => _analyzer.AnalyzeWindow(rect, cal, scanShop, scanInformants, scanHudOcr));

            if (scan.DetectedHand.Count > 0)
            {
                _emptyHandStreak = 0;
                _state.Hand = scan.DetectedHand;
            }
            else if (scan.IsShopOpen || isManual || ++_emptyHandStreak >= 2)
            {
                // Immediately wipe stale hand highlights when entering Table Service Shop or after 2 empty frames!
                _state.Hand.Clear();
            }

            // 1. STRICT Automatic Shop Purchase Tracker (prevents phantom duplicates!)
            int prevMoney = _state.Money;
            int? newMoney = scan.HudStats?.Money;
            int? newInfCount = scan.HudStats?.InformantCount;

            if (scanShop)
            {
                if (scan.IsShopOpen)
                {
                    var curKeys = scan.DetectedShop.Select(o => $"{o.Kind}_{o.ItemId}").ToHashSet();
                    bool looksLikeReroll = _prevShopOffers.Count >= 2 && curKeys.Count >= 2 &&
                                           _prevShopOffers.Keys.Count(k => !curKeys.Contains(k)) >= 2;
                    if (looksLikeReroll)
                        _boughtThisShop.Clear();

                    if (!looksLikeReroll && _prevShopOffers.Count > 0)
                    {
                        foreach (var kv in _prevShopOffers)
                        {
                            if (curKeys.Contains(kv.Key) || _boughtThisShop.Contains(kv.Key)) continue;
                            var gone = kv.Value;
                            int spent = newMoney.HasValue ? (prevMoney - newMoney.Value) : 0;
                            bool paidItemPrice = spent >= Math.Max(1, gone.Price - 1) && spent <= gone.Price + 2;
                            bool infIncreased = newInfCount.HasValue && newInfCount.Value > _state.Jokers.Count;

                            if (gone.Kind == "joker" && !_state.Jokers.Any(j => j.JokerId == gone.ItemId) &&
                                (infIncreased || (paidItemPrice && (!newInfCount.HasValue || _state.Jokers.Count < newInfCount.Value))))
                            {
                                if (_state.Jokers.Count < _engine.GetMaxJokerSlots(_state))
                                {
                                    _state.Jokers.Add(new SGEquippedJoker { JokerId = gone.ItemId, Edition = gone.Edition });
                                    _boughtThisShop.Add(kv.Key);
                                    var jName = _engine.GetJoker(gone.ItemId)?.Name ?? $"#{gone.ItemId}";
                                    _autoPurchaseNote = $"Auto-equipped {jName}!";
                                }
                            }
                            else if (gone.Kind == "planet" && paidItemPrice)
                            {
                                var pDef = _engine.GetPlanet(gone.ItemId);
                                if (pDef != null)
                                {
                                    int nextLv = (_state.HandLevels.TryGetValue(pDef.HandType, out int curLv) ? curLv : 1) + 1;
                                    _state.HandLevels[pDef.HandType] = nextLv;
                                    _boughtThisShop.Add(kv.Key);
                                    _autoPurchaseNote = $"Auto-upgraded {pDef.Name} (Lv.{nextLv})!";
                                }
                            }
                        }
                    }

                    _prevShopOffers = scan.DetectedShop
                        .GroupBy(o => $"{o.Kind}_{o.ItemId}")
                        .ToDictionary(g => g.Key, g => g.First());
                    _shopOffers = scan.DetectedShop;
                    if (scan.ShopRerollCost.HasValue) _shopRerollCost = scan.ShopRerollCost.Value;
                    _shopRerollBox = scan.ShopRerollBox;
                }
                else if (scan.DetectedHand.Count > 0)
                {
                    _prevShopOffers.Clear();
                    _boughtThisShop.Clear();
                    _shopOffers.Clear();
                    _shopRerollCost = 4;
                    _shopRerollBox = null;
                }
            }

            // 2. HARD SYNC Informants list to the game's exact "Informants: N/5" count!
            if (newInfCount.HasValue)
            {
                _detectedInformantSlots = newInfCount.Value;
                if (_clickThrough)
                {
                    if (newInfCount.Value == 0 && _state.Jokers.Count > 0)
                        _state.Jokers.Clear();
                    else if (_state.Jokers.Count > newInfCount.Value)
                        _state.Jokers = _state.Jokers.Take(newInfCount.Value).ToList();
                }
            }

            if (scanInformants && scan.DetectedJokers.Count > 0)
            {
                int targetCount = newInfCount ?? scan.DetectedJokers.Count;
                if (_state.Jokers.Count < targetCount)
                {
                    int needed = targetCount - _state.Jokers.Count;
                    var existingIds = _state.Jokers.Select(j => j.JokerId).ToHashSet();
                    foreach (var det in scan.DetectedJokers)
                    {
                        if (needed <= 0) break;
                        if (!existingIds.Contains(det.JokerId))
                        {
                            _state.Jokers.Add(det);
                            existingIds.Add(det.JokerId);
                            needed--;
                        }
                    }
                }
            }

            // 2b. Clicked Informant Tooltip Sync!
            // Clicking any Informant in the left sidebar shows its exact name & edition ("Mirror Crown" + "Fear: +50 Chips.")
            if (scan.HudStats?.InspectedJoker != null)
            {
                var insp = scan.HudStats.InspectedJoker;
                var existing = _state.Jokers.FirstOrDefault(j => j.JokerId == insp.JokerId);
                if (existing != null)
                {
                    if (existing.Edition != insp.Edition && insp.Edition > 0)
                    {
                        existing.Edition = insp.Edition;
                        _autoPurchaseNote = $"Synced {insp.Name} edition!";
                    }
                }
                else
                {
                    int limit = newInfCount ?? _engine.GetMaxJokerSlots(_state);
                    if (_state.Jokers.Count < limit)
                    {
                        _state.Jokers.Add(new SGEquippedJoker { JokerId = insp.JokerId, Edition = insp.Edition });
                        _autoPurchaseNote = $"Synced {insp.Name} from tooltip!";
                    }
                }
            }

            // 2c. Sync Held Wax Seals (right sidebar "Wax Seals: N/2")
            int? newWaxCount = scan.HudStats?.WaxSealCount;
            if (newWaxCount.HasValue && newWaxCount.Value == 0)
            {
                _heldWaxSeals.Clear();
            }
            else if (scanInformants)
            {
                if (scan.DetectedWaxSeals.Count > 0)
                    _heldWaxSeals = newWaxCount.HasValue
                        ? scan.DetectedWaxSeals.Take(newWaxCount.Value).ToList()
                        : scan.DetectedWaxSeals;
                else if (newWaxCount.HasValue && newWaxCount.Value == 0)
                    _heldWaxSeals.Clear();
            }

            // 3. Auto-sync Hand Levels from either the "Hand" popup modal OR the top-center "Two Pair Level 2" banner!
            if (scan.HudStats?.SyncedHandLevels != null)
            {
                int upgradedCount = 0;
                foreach (var kv in scan.HudStats.SyncedHandLevels)
                {
                    if (!_state.HandLevels.TryGetValue(kv.Key, out int oldLv) || oldLv != kv.Value)
                    {
                        _state.HandLevels[kv.Key] = kv.Value;
                        upgradedCount++;
                    }
                }
                if (upgradedCount > 0)
                    _autoPurchaseNote = $"Synced {upgradedCount} Hand Level(s)!";
            }

            // Auto-sync live Goal Score, Current Score, Plays, Discards, and Insider Info ALWAYS (even in F8 mode, unless user is actively typing in that box!)
            if (scan.HudStats != null)
            {
                _updatingInputs = true;
                if (scan.HudStats.TargetScore.HasValue && !TxtTargetScore.IsKeyboardFocused)
                {
                    int newGoal = scan.HudStats.TargetScore.Value;
                    if (newGoal != _state.TargetScore)
                    {
                        // New round started! Reset CurrentScore to 0 unless OCR explicitly read a live non-zero score
                        _state.CurrentScore = scan.HudStats.CurrentScore ?? 0;
                        // If a brand new match started (Round 1 goal 120/150 with 0 Informants), reset Hand Levels back to Lv.1
                        if (newGoal <= 150 && _detectedInformantSlots == 0)
                            _state.HandLevels = _engine.DefaultHandLevels();
                    }
                    _state.TargetScore = newGoal;
                    TxtTargetScore.Text = _state.TargetScore.ToString();
                }
                if (scan.HudStats.CurrentScore.HasValue)
                {
                    _state.CurrentScore = scan.HudStats.CurrentScore.Value;
                }
                if (scan.HudStats.HandsRemaining.HasValue && !TxtHands.IsKeyboardFocused)
                {
                    _state.HandsRemaining = scan.HudStats.HandsRemaining.Value;
                    TxtHands.Text = _state.HandsRemaining.ToString();
                }
                if (scan.HudStats.DiscardsRemaining.HasValue && !TxtDiscards.IsKeyboardFocused)
                {
                    _state.DiscardsRemaining = scan.HudStats.DiscardsRemaining.Value;
                    TxtDiscards.Text = _state.DiscardsRemaining.ToString();
                }
                if (scan.HudStats.Money.HasValue && !TxtMoney.IsKeyboardFocused)
                {
                    _state.Money = scan.HudStats.Money.Value;
                    TxtMoney.Text = _state.Money.ToString();
                }
                _updatingInputs = false;
            }

            ScanStatusText.Text = string.IsNullOrEmpty(_autoPurchaseNote)
                ? $"{DateTime.Now:HH:mm:ss} · {scan.StatusNote}"
                : $"{DateTime.Now:HH:mm:ss} · {_autoPurchaseNote} · {scan.StatusNote}";
            if (!string.IsNullOrEmpty(_autoPurchaseNote) && _scanTickCount % 8 == 0)
                _autoPurchaseNote = "";

            // Smooth rendering: only rebuild HUD/highlight visuals when cards, positions, shop, or buffs actually changed
            string sig = BuildRenderSignature();
            if (isManual || sig != _lastRenderSig)
            {
                _lastRenderSig = sig;
                RecomputeAndRender();
            }
        }
        catch (Exception ex)
        {
            ScanStatusText.Text = $"Scan error: {ex.Message}";
        }
        finally
        {
            _isScanning = false;
        }
    }

    private string BuildRenderSignature()
    {
        var handSig = string.Join(",", _state.Hand.Select(c =>
        {
            int bx = c.ScreenBox.HasValue ? (int)(c.ScreenBox.Value.X / 5) : 0;
            int by = c.ScreenBox.HasValue ? (int)(c.ScreenBox.Value.Y / 5) : 0;
            return $"{c.Suit}:{c.Rank}:{c.Enhancement}:{c.Edition}:{bx}:{by}";
        }));
        var jSig = string.Join(",", _state.Jokers.Select(j => $"{j.JokerId}:{j.Edition}:{j.Stacks}"));
        var sSig = string.Join(",", _shopOffers.Select(o => $"{o.Kind}:{o.ItemId}"));
        var lSig = string.Join(",", _state.HandLevels.Where(kv => kv.Value > 1).Select(kv => $"{kv.Key}:{kv.Value}"));
        var wSig = string.Join(",", _heldWaxSeals);
        return $"{handSig}|{jSig}|{_detectedInformantSlots}|{sSig}|{lSig}|{wSig}|{_shopRerollCost}|{_state.CurrentScore}|{_state.TargetScore}|{_state.HandsRemaining}|{_state.DiscardsRemaining}|{_state.Money}";
    }

    // ─── Calculation & HUD + On-Screen Highlight Rendering ───────────────────
    private void RecomputeAndRender()
    {
        int maxSlots = _engine.GetMaxJokerSlots(_state);
        int pointsNeeded = Math.Max(0, _state.TargetScore - _state.CurrentScore);
        InformantsHeaderText.Text = $"ACTIVE INFORMANTS ({_state.Jokers.Count}/{maxSlots})";
        RunStatsText.Text = _state.CurrentScore > 0
            ? $"Need {pointsNeeded:N0} ({_state.CurrentScore:N0}/{_state.TargetScore:N0}) · H{_state.HandsRemaining} D{_state.DiscardsRemaining} · ${_state.Money}"
            : $"Need {pointsNeeded:N0} · H{_state.HandsRemaining} D{_state.DiscardsRemaining} · ${_state.Money}";

        // Render active Informants chips
        ActiveJokersPanel.Children.Clear();
        if (_state.Jokers.Count == 0)
        {
            ActiveJokersPanel.Children.Add(new TextBlock
            {
                Text = _detectedInformantSlots > 0
                    ? $"{_detectedInformantSlots} Informant(s) in-game — click each once to auto-sync!"
                    : "None equipped (auto-equips from shop or click in-game)",
                Foreground = new SolidColorBrush(_detectedInformantSlots > 0 ? Color.FromRgb(251, 191, 36) : Color.FromRgb(100, 116, 139)),
                FontSize = 10,
                TextWrapping = TextWrapping.Wrap
            });
        }
        else
        {
            foreach (var j in _state.Jokers)
            {
                var def = _engine.GetJoker(j.JokerId);
                string label = def != null ? def.Name : $"#{j.JokerId}";
                if (j.Edition == 1) label += " [Fear]";
                else if (j.Edition == 2) label += " [Cunning]";
                else if (j.Edition == 3) label += " [Delight]";
                else if (j.Edition == 4) label += " [Neg]";
                if (def?.Scaling != null) label += $" ({j.Stacks})";
                var chip = MakePill(label, Color.FromArgb(40, 212, 184, 118), Color.FromRgb(247, 228, 166));
                if (!_clickThrough)
                {
                    chip.Cursor = Cursors.Hand;
                    chip.ToolTip = "Click to +1 stack · Right-click to remove";
                    chip.MouseLeftButtonUp += (_, _) => { j.Stacks++; RecomputeAndRender(); };
                    chip.MouseRightButtonUp += (_, _) => { _state.Jokers.Remove(j); RecomputeAndRender(); };
                }
                ActiveJokersPanel.Children.Add(chip);
            }
            if (_detectedInformantSlots > _state.Jokers.Count)
            {
                ActiveJokersPanel.Children.Add(new TextBlock
                {
                    Text = $" (+{_detectedInformantSlots - _state.Jokers.Count} unsynced — click in-game)",
                    Foreground = new SolidColorBrush(Color.FromRgb(251, 191, 36)),
                    FontSize = 9.5,
                    VerticalAlignment = VerticalAlignment.Center
                });
            }
        }

        // Render any upgraded Hand Levels (Lv.2+) cleanly in the HUD so Lager upgrades are always visible!
        UpgradedLevelsPanel.Children.Clear();
        var upgraded = _dataset.Hands
            .Where(h => _state.HandLevels.TryGetValue(h.Type, out int lv) && lv > 1)
            .OrderBy(h => h.Priority)
            .ToList();
        if (upgraded.Count > 0)
        {
            UpgradedLevelsPanel.Visibility = Visibility.Visible;
            foreach (var h in upgraded)
            {
                int lv = _state.HandLevels[h.Type];
                int chips = h.BaseChips + (lv - 1) * h.GrowthChips;
                int mult = h.BaseMult + (lv - 1) * h.GrowthMult;
                UpgradedLevelsPanel.Children.Add(MakePill(
                    $"{h.Name} Lv.{lv} ({chips}×{mult})",
                    Color.FromArgb(42, 56, 189, 248),
                    Color.FromRgb(125, 211, 252)));
            }
        }
        else
        {
            UpgradedLevelsPanel.Visibility = Visibility.Collapsed;
        }

        // Editable hand strip (in F8 Interactive Drawer)
        EditableHandPanel.Children.Clear();
        foreach (var card in _state.Hand)
        {
            var cChip = MakePill($"{card.ShortLabel} ✕", Color.FromArgb(40, 56, 189, 248), SuitColor(card.Suit));
            cChip.Cursor = Cursors.Hand;
            var captured = card;
            cChip.MouseLeftButtonUp += (_, _) =>
            {
                _state.Hand.Remove(captured);
                RecomputeAndRender();
            };
            EditableHandPanel.Children.Add(cChip);
        }

        // Compute best plays
        HighlightCanvas.Children.Clear();
        BestPlayCardsPanel.Children.Clear();
        RunnerUpPanel.Children.Clear();

        var topPlays = _engine.FindBestPlays(_state, 3);
        var top = topPlays.FirstOrDefault();

        if (top == null)
        {
            BestHandNameText.Text = "Waiting for cards...";
            BestTotalScoreText.Text = "0";
            BestFormulaText.Text = "Press F9 during a Scarlet Gambit hand, F7 to align scan boxes, or F8 → Load Sample.";
            ClearBadge.Text = "";
            ReorderBorder.Visibility = Visibility.Collapsed;
            WaxSealBorder.Visibility = Visibility.Collapsed;
            DiscardBorder.Visibility = Visibility.Collapsed;
        }
        else
        {
            BestHandNameText.Text = $"{top.HandName}  Lv.{top.HandLevel}";
            BestTotalScoreText.Text = top.TotalScore.ToString("N0");
            BestFormulaText.Text = $"{top.FinalChips:N0} Chips × {top.FinalMult:0.##} Integrity";

            if (top.ClearsTarget)
            {
                ClearBadge.Text = "✓ CLEARS BLIND";
                ClearBadge.Foreground = new SolidColorBrush(Color.FromRgb(52, 211, 153));
            }
            else
            {
                int rem = Math.Max(0, _state.TargetScore - _state.CurrentScore - (int)top.TotalScore);
                ClearBadge.Text = $"-{rem:N0} to goal";
                ClearBadge.Foreground = new SolidColorBrush(Color.FromRgb(251, 191, 36));
            }

            foreach (var c in top.PlayedCards)
            {
                bool scores = top.ScoringUids.Contains(c.Uid);
                var pill = MakePill(
                    c.ShortLabel,
                    scores ? Color.FromArgb(65, 212, 184, 118) : Color.FromArgb(30, 148, 163, 184),
                    scores ? Color.FromRgb(254, 243, 199) : Color.FromRgb(148, 163, 184));
                BestPlayCardsPanel.Children.Add(pill);

                // Draw glowing PLAY highlight + detected card label right over the card on screen!
                if (c.ScreenBox.HasValue)
                    DrawScreenHighlight(c.ScreenBox.Value, $"PLAY · {c.ShortLabel}", Color.FromRgb(212, 184, 118), Color.FromArgb(40, 212, 184, 118));
            }

            // Show subtle blue detection outline on other detected hand cards so user can verify every card read
            var playUidSet = top.PlayedCards.Select(x => x.Uid).ToHashSet();
            foreach (var c in _state.Hand)
            {
                if (!playUidSet.Contains(c.Uid) && c.ScreenBox.HasValue)
                    DrawScreenHighlight(c.ScreenBox.Value, c.ShortLabel, Color.FromArgb(140, 148, 163, 184), Color.FromArgb(14, 148, 163, 184));
            }

            // Runner-ups
            for (int i = 1; i < topPlays.Count; i++)
            {
                var p = topPlays[i];
                var row = new TextBlock
                {
                    Text = $"#{i + 1} {p.HandName}: {p.TotalScore:N0}  ({string.Join(" ", p.PlayedCards.Select(x => x.ShortLabel))})",
                    Foreground = new SolidColorBrush(Color.FromRgb(148, 163, 184)),
                    FontSize = 10,
                    Margin = new Thickness(0, 1, 0, 0)
                };
                RunnerUpPanel.Children.Add(row);
            }

            // Optimal Informant Reorder check
            _lastReorder = _engine.FindBestJokerOrder(_state, top.PlayedCards);
            if (_lastReorder.Improved)
            {
                var names = _lastReorder.BestOrderUids
                    .Select(uid => _state.Jokers.FirstOrDefault(j => j.Uid == uid))
                    .Where(j => j != null)
                    .Select(j => _engine.GetJoker(j!.JokerId)?.Name ?? $"#{j.JokerId}");
                ReorderText.Text = $"+{_lastReorder.Gain:N0} pts → {string.Join(" → ", names)}";
                ReorderBorder.Visibility = Visibility.Visible;
            }
            else
            {
                ReorderBorder.Visibility = Visibility.Collapsed;
            }

            // Held Wax Seal Advice (simulates applying held Wax Seals to your current hand!)
            var waxAdvice = _engine.EvaluateHeldWaxSeals(_state, _heldWaxSeals);
            if (waxAdvice != null)
            {
                WaxSealBorder.Visibility = Visibility.Visible;
                WaxSealHeaderText.Text = $"WAX SEAL · {waxAdvice.SealName.ToUpperInvariant()}";
                WaxSealGainText.Text = waxAdvice.ScoreGain > 20 ? $"+{waxAdvice.ScoreGain:N0} pts" : "VALUE";
                WaxSealBodyText.Text = waxAdvice.Summary;

                foreach (var tc in waxAdvice.TargetCards)
                {
                    if (tc.ScreenBox.HasValue)
                        DrawScreenHighlight(tc.ScreenBox.Value, $"SEAL · {waxAdvice.SealName}", Color.FromRgb(192, 132, 252), Color.FromArgb(24, 192, 132, 252));
                }
            }
            else
            {
                WaxSealBorder.Visibility = Visibility.Collapsed;
            }

            // Best Discard check
            var disc = _engine.FindBestDiscard(_state);
            if (disc != null && disc.DiscardCards.Count > 0 && !top.ClearsTarget)
            {
                DiscardBorder.Visibility = Visibility.Visible;
                DiscardGainText.Text = disc.ExpectedGain >= 0
                    ? $"EV +{disc.ExpectedGain:N0} pts"
                    : $"EV {disc.ExpectedNextScore:N0} pts";
                DiscardCardsText.Text = "Drop: " + string.Join("  ", disc.DiscardCards.Select(c => c.ShortLabel));
                DiscardReasonText.Text = disc.Reason;

                var playUids = top.PlayedCards.Select(c => c.Uid).ToHashSet();
                foreach (var dc in disc.DiscardCards)
                {
                    if (dc.ScreenBox.HasValue && !playUids.Contains(dc.Uid))
                        DrawScreenHighlight(dc.ScreenBox.Value, "DISC", Color.FromRgb(244, 63, 94), Color.FromArgb(30, 244, 63, 94));
                }
            }
            else
            {
                DiscardBorder.Visibility = Visibility.Collapsed;
            }
        }

        // Shop Advice
        ShopAdvicePanel.Children.Clear();
        if (_shopOffers.Count > 0)
        {
            var advices = _engine.EvaluateShopOffers(_state, _shopOffers);
            ShopBorder.Visibility = Visibility.Visible;
            foreach (var adv in advices.Take(4))
            {
                Color c = adv.Verdict == "MUST BUY" ? Color.FromRgb(52, 211, 153)
                        : adv.Verdict == "STRONG BUY" ? Color.FromRgb(247, 228, 166)
                        : Color.FromRgb(148, 163, 184);
                var tb = new TextBlock
                {
                    Text = $"[{adv.Verdict}] {adv.Name} (${adv.Offer.Price}) — {adv.Reason}",
                    Foreground = new SolidColorBrush(c),
                    FontSize = 10,
                    TextWrapping = TextWrapping.Wrap,
                    Margin = new Thickness(0, 2, 0, 0)
                };
                ShopAdvicePanel.Children.Add(tb);

                if (adv.Offer.ScreenBox.HasValue)
                    DrawScreenHighlight(adv.Offer.ScreenBox.Value, $"{adv.Verdict} · {adv.Name}", c, Color.FromArgb(30, c.R, c.G, c.B));
            }

            // Smart Economy / Interest-Aware Reroll Advice
            var (rBadge, rReason, shouldReroll) = _engine.EvaluateShopReroll(_state, advices, _shopRerollCost);
            Color rColor = shouldReroll ? Color.FromRgb(52, 211, 153) : Color.FromRgb(251, 191, 36);
            ShopAdvicePanel.Children.Add(new Border
            {
                Background = new SolidColorBrush(Color.FromArgb(32, rColor.R, rColor.G, rColor.B)),
                BorderBrush = new SolidColorBrush(Color.FromArgb(110, rColor.R, rColor.G, rColor.B)),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(5),
                Padding = new Thickness(6, 4, 6, 4),
                Margin = new Thickness(0, 6, 0, 0),
                Child = new TextBlock
                {
                    Text = $"[{rBadge}] {rReason}",
                    Foreground = new SolidColorBrush(rColor),
                    FontSize = 10,
                    FontWeight = FontWeights.SemiBold,
                    TextWrapping = TextWrapping.Wrap
                }
            });

            if (_shopRerollBox.HasValue)
                DrawScreenHighlight(_shopRerollBox.Value, rBadge, rColor, Color.FromArgb(20, rColor.R, rColor.G, rColor.B));
        }
        else
        {
            ShopBorder.Visibility = Visibility.Collapsed;
        }
    }

    private void DrawScreenHighlight(Rect physicalRect, string badge, Color borderColor, Color fillColor)
    {
        var (sx, sy) = GetFromDeviceScale();
        // Expand border slightly outside card edges with transparent interior so card pixels stay untouched for auto-scans
        double x = physicalRect.X * sx - 3;
        double y = physicalRect.Y * sy - 3;
        double w = Math.Max(24, physicalRect.Width * sx) + 6;
        double h = Math.Max(32, physicalRect.Height * sy) + 6;

        var frame = new Border
        {
            Width = w,
            Height = h,
            BorderBrush = new SolidColorBrush(borderColor),
            BorderThickness = new Thickness(2.5),
            Background = Brushes.Transparent,
            CornerRadius = new CornerRadius(8)
        };
        Canvas.SetLeft(frame, x);
        Canvas.SetTop(frame, y);
        HighlightCanvas.Children.Add(frame);

        var tag = new Border
        {
            Background = new SolidColorBrush(Color.FromArgb(238, 10, 14, 24)),
            BorderBrush = new SolidColorBrush(borderColor),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(4),
            Padding = new Thickness(5, 1, 5, 1),
            Child = new TextBlock
            {
                Text = badge,
                Foreground = new SolidColorBrush(borderColor),
                FontWeight = FontWeights.Bold,
                FontSize = 10
            }
        };
        Canvas.SetLeft(tag, x + 2);
        Canvas.SetTop(tag, Math.Max(0, y - 22));
        HighlightCanvas.Children.Add(tag);
    }

    private static Border MakePill(string text, Color bg, Color fg) => new()
    {
        Background = new SolidColorBrush(bg),
        BorderBrush = new SolidColorBrush(Color.FromArgb(110, fg.R, fg.G, fg.B)),
        BorderThickness = new Thickness(1),
        CornerRadius = new CornerRadius(5),
        Padding = new Thickness(6, 2, 6, 2),
        Margin = new Thickness(0, 0, 4, 4),
        Child = new TextBlock
        {
            Text = text,
            Foreground = new SolidColorBrush(fg),
            FontSize = 10.5,
            FontWeight = FontWeights.SemiBold
        }
    };

    private static Color SuitColor(int suit) => suit switch
    {
        1 => Color.FromRgb(147, 197, 253), // Moon
        2 => Color.FromRgb(253, 164, 175), // Rose
        3 => Color.FromRgb(125, 211, 252), // Snowflake
        4 => Color.FromRgb(110, 231, 183), // Feather
        _ => Color.FromRgb(226, 232, 240),
    };

    // ─── HUD Dragging (Interactive Mode) ─────────────────────────────────────
    private void HudHeader_MouseLeftButtonDown(object sender, MouseButtonEventArgs e)
    {
        if (_clickThrough) return;
        _draggingHud = true;
        _hudDragStartMouse = e.GetPosition(HudCanvas);
        _hudDragStartLeft = Canvas.GetLeft(HudPanel);
        _hudDragStartTop = Canvas.GetTop(HudPanel);
        HudHeader.CaptureMouse();
        HudHeader.MouseMove += HudHeader_MouseMove;
        HudHeader.MouseLeftButtonUp += HudHeader_MouseLeftButtonUp;
    }

    private void HudHeader_MouseMove(object sender, MouseEventArgs e)
    {
        if (!_draggingHud) return;
        Point cur = e.GetPosition(HudCanvas);
        Canvas.SetLeft(HudPanel, Math.Clamp(_hudDragStartLeft + (cur.X - _hudDragStartMouse.X), 0, Math.Max(0, ActualWidth - 120)));
        Canvas.SetTop(HudPanel, Math.Clamp(_hudDragStartTop + (cur.Y - _hudDragStartMouse.Y), 0, Math.Max(0, ActualHeight - 60)));
    }

    private void HudHeader_MouseLeftButtonUp(object sender, MouseButtonEventArgs e)
    {
        _draggingHud = false;
        HudHeader.ReleaseMouseCapture();
        HudHeader.MouseMove -= HudHeader_MouseMove;
        HudHeader.MouseLeftButtonUp -= HudHeader_MouseLeftButtonUp;

        _calibration.HudX = Canvas.GetLeft(HudPanel);
        _calibration.HudY = Canvas.GetTop(HudPanel);
        _calibration.Save();
    }

    private void DockHud(double x, double y)
    {
        double clampedX = Math.Clamp(x, 8, Math.Max(8, ActualWidth - HudPanel.Width - 12));
        double clampedY = Math.Clamp(y, 8, Math.Max(8, ActualHeight - 160));
        Canvas.SetLeft(HudPanel, clampedX);
        Canvas.SetTop(HudPanel, clampedY);
        _calibration.HudX = clampedX;
        _calibration.HudY = clampedY;
        _calibration.Save();
    }

    private void BtnDockTopLeft_Click(object sender, RoutedEventArgs e) => DockHud(18, 18);
    private void BtnDockTopRight_Click(object sender, RoutedEventArgs e) => DockHud(ActualWidth - HudPanel.Width - 18, 56);
    private void BtnDockBottomLeft_Click(object sender, RoutedEventArgs e) => DockHud(18, Math.Max(18, ActualHeight - 460));
    private void BtnDockBottomRight_Click(object sender, RoutedEventArgs e) => DockHud(ActualWidth - HudPanel.Width - 18, Math.Max(18, ActualHeight - 460));

    // ─── F7 Visual ROI Calibration ───────────────────────────────────────────
    private void ToggleCalibrationMode()
    {
        if (_calibrating) ExitCalibrationMode(save: false);
        else EnterCalibrationMode();
    }

    private void EnterCalibrationMode()
    {
        _calibrating = true;
        ApplyClickThrough(false);
        CalibrateCanvas.Visibility = Visibility.Visible;
        HudPanel.Visibility = Visibility.Collapsed;

        // Clear any previous boxes (keep index 0 = top instruction bar)
        while (CalibrateCanvas.Children.Count > 1)
            CalibrateCanvas.Children.RemoveAt(1);
        _calBoxes.Clear();

        double w = ActualWidth > 100 ? ActualWidth : 1280;
        double h = ActualHeight > 100 ? ActualHeight : 720;

        AddCalibrationBox("INFORMANTS BAR", _calibration.InformantsRoi, Color.FromRgb(212, 184, 118), w, h);
        AddCalibrationBox("HAND CARDS ZONE", _calibration.HandRoi, Color.FromRgb(52, 211, 153), w, h);
        AddCalibrationBox("TABLE SERVICE SHOP", _calibration.ShopRoi, Color.FromRgb(56, 189, 248), w, h);
    }

    private void AddCalibrationBox(string label, NormalizedRect norm, Color color, double canvasW, double canvasH)
    {
        var box = new CalibrationBox(label, norm, color, canvasW, canvasH);
        _calBoxes.Add(box);
        CalibrateCanvas.Children.Add(box.Container);
    }

    private void ExitCalibrationMode(bool save)
    {
        if (save && _calBoxes.Count == 3)
        {
            double w = Math.Max(1, ActualWidth);
            double h = Math.Max(1, ActualHeight);
            _calibration.InformantsRoi = _calBoxes[0].ToNormalized(w, h);
            _calibration.HandRoi = _calBoxes[1].ToNormalized(w, h);
            _calibration.ShopRoi = _calBoxes[2].ToNormalized(w, h);
            _calibration.Save();
            ScanStatusText.Text = "Saved custom ROI calibration!";
        }
        _calibrating = false;
        CalibrateCanvas.Visibility = Visibility.Collapsed;
        HudPanel.Visibility = Visibility.Visible;
        ApplyClickThrough(true);
    }

    private void BtnSaveCalibration_Click(object sender, RoutedEventArgs e) => ExitCalibrationMode(save: true);
    private void BtnCancelCalibration_Click(object sender, RoutedEventArgs e) => ExitCalibrationMode(save: false);
    private void BtnResetCalibration_Click(object sender, RoutedEventArgs e)
    {
        _calibration = new ScanCalibration();
        _calibration.Save();
        EnterCalibrationMode();
    }

    // ─── Interactive Mode Button Handlers ────────────────────────────────────
    private void BtnToggleInteractive_Click(object sender, RoutedEventArgs e) => ApplyClickThrough(!_clickThrough);
    private void BtnQuit_Click(object sender, RoutedEventArgs e) => Close();
    private async void BtnScanNow_Click(object sender, RoutedEventArgs e) => await TriggerScanAsync(isManual: true);
    private void BtnStartCalibrate_Click(object sender, RoutedEventArgs e) => EnterCalibrationMode();

    private void BtnToggleAutoScan_Click(object sender, RoutedEventArgs e)
    {
        _autoScan = !_autoScan;
        BtnAutoScan.Content = _autoScan ? "Auto-Scan: ON" : "Auto-Scan: OFF";
    }

    private void BtnToggleShopScan_Click(object sender, RoutedEventArgs e)
    {
        _shopScan = !_shopScan;
        BtnShopScan.Content = _shopScan ? "Shop Scan: AUTO" : "Shop Scan: OFF";
        if (!_shopScan) { _shopOffers.Clear(); RecomputeAndRender(); }
    }

    private void BtnApplyReorder_Click(object sender, RoutedEventArgs e)
    {
        if (_lastReorder == null || !_lastReorder.Improved) return;
        var map = _state.Jokers.ToDictionary(j => j.Uid);
        _state.Jokers = _lastReorder.BestOrderUids.Where(id => map.ContainsKey(id)).Select(id => map[id]).ToList();
        RecomputeAndRender();
    }

    private void BtnLoadSample_Click(object sender, RoutedEventArgs e)
    {
        _state.Hand = new List<SGCard>
        {
            new() { Suit = 2, Rank = 1 },
            new() { Suit = 2, Rank = 13 },
            new() { Suit = 2, Rank = 12, Enhancement = 1 },
            new() { Suit = 2, Rank = 10 },
            new() { Suit = 2, Rank = 7 },
            new() { Suit = 1, Rank = 13, Enhancement = 5 },
            new() { Suit = 3, Rank = 6 },
            new() { Suit = 4, Rank = 4 },
        };
        _state.Jokers = new List<SGEquippedJoker>
        {
            new() { JokerId = 35 }, // Coronation (×2 per K/Q)
            new() { JokerId = 3 },  // Rouge (Rose +4 Mult)
            new() { JokerId = 1 },  // Street Informant (+4 Mult)
        };
        _shopOffers = new List<SGShopOffer>
        {
            new() { Kind = "joker", ItemId = 25, Price = 8 }, // Mimicry
            new() { Kind = "planet", ItemId = 5, Price = 3 }, // Flush Lager
        };
        ScanStatusText.Text = "Sample hand & shop loaded — press F8 to test click-through!";
        RecomputeAndRender();
    }

    private void RunParam_Changed(object sender, TextChangedEventArgs e)
    {
        if (_state == null || _updatingInputs) return;
        if (int.TryParse(TxtTargetScore?.Text, out int goal) && goal > 0) _state.TargetScore = goal;
        if (int.TryParse(TxtHands?.Text, out int h) && h >= 0) _state.HandsRemaining = h;
        if (int.TryParse(TxtDiscards?.Text, out int d) && d >= 0) _state.DiscardsRemaining = d;
        if (int.TryParse(TxtMoney?.Text, out int m) && m >= 0) _state.Money = m;
        RecomputeAndRender();
    }

    private void BtnAddJoker_Click(object sender, RoutedEventArgs e)
    {
        if (CmbAddJoker.SelectedItem is SGJokerDef j)
        {
            _state.Jokers.Add(new SGEquippedJoker { JokerId = j.Id });
            RecomputeAndRender();
        }
    }

    private void BtnClearJokers_Click(object sender, RoutedEventArgs e)
    {
        _state.Jokers.Clear();
        RecomputeAndRender();
    }

    private void BtnAddCard_Click(object sender, RoutedEventArgs e)
    {
        int suit = CmbSuit.SelectedIndex + 1;
        int rank = CmbRank.SelectedIndex + 1;
        if (suit >= 1 && suit <= 4 && rank >= 1 && rank <= 13)
        {
            _state.Hand.Add(new SGCard { Suit = suit, Rank = rank });
            RecomputeAndRender();
        }
    }

    private void BtnClearHand_Click(object sender, RoutedEventArgs e)
    {
        _state.Hand.Clear();
        RecomputeAndRender();
    }

    private void BtnLevelUpHand_Click(object sender, RoutedEventArgs e)
    {
        if (CmbHandLevel.SelectedItem is string s)
        {
            int idx = s.IndexOf(':');
            if (idx > 0 && int.TryParse(s[..idx], out int ht))
            {
                _state.HandLevels[ht] = (_state.HandLevels.TryGetValue(ht, out int lv) ? lv : 1) + 1;
                RecomputeAndRender();
            }
        }
    }

    private void BtnResetLevels_Click(object sender, RoutedEventArgs e)
    {
        _state.HandLevels = _engine.DefaultHandLevels();
        RecomputeAndRender();
    }

    // ─── Draggable + Resizable Calibration Rectangle Helper ──────────────────
    private sealed class CalibrationBox
    {
        public Border Container { get; }
        private bool _dragging;
        private bool _resizing;
        private Point _startMouse;
        private double _startLeft, _startTop, _startW, _startH;

        public CalibrationBox(string label, NormalizedRect norm, Color color, double canvasW, double canvasH)
        {
            var grid = new Grid();
            var header = new Border
            {
                Background = new SolidColorBrush(Color.FromArgb(220, 10, 14, 24)),
                BorderBrush = new SolidColorBrush(color),
                BorderThickness = new Thickness(0, 0, 0, 1),
                Padding = new Thickness(8, 3, 8, 3),
                VerticalAlignment = VerticalAlignment.Top,
                Child = new TextBlock
                {
                    Text = label,
                    Foreground = new SolidColorBrush(color),
                    FontWeight = FontWeights.Bold,
                    FontSize = 11
                }
            };
            grid.Children.Add(header);

            var handle = new Border
            {
                Width = 18,
                Height = 18,
                HorizontalAlignment = HorizontalAlignment.Right,
                VerticalAlignment = VerticalAlignment.Bottom,
                Background = new SolidColorBrush(color),
                CornerRadius = new CornerRadius(3, 0, 0, 0),
                Cursor = Cursors.SizeNWSE
            };
            grid.Children.Add(handle);

            Container = new Border
            {
                Width = Math.Max(80, norm.W * canvasW),
                Height = Math.Max(60, norm.H * canvasH),
                Background = new SolidColorBrush(Color.FromArgb(40, color.R, color.G, color.B)),
                BorderBrush = new SolidColorBrush(color),
                BorderThickness = new Thickness(2.5),
                CornerRadius = new CornerRadius(6),
                Cursor = Cursors.SizeAll,
                Child = grid
            };
            Canvas.SetLeft(Container, norm.X * canvasW);
            Canvas.SetTop(Container, norm.Y * canvasH);

            Container.MouseLeftButtonDown += (s, e) =>
            {
                if (e.OriginalSource == handle) return;
                _dragging = true;
                _startMouse = e.GetPosition(Container.Parent as IInputElement);
                _startLeft = Canvas.GetLeft(Container);
                _startTop = Canvas.GetTop(Container);
                Container.CaptureMouse();
                e.Handled = true;
            };
            Container.MouseMove += (s, e) =>
            {
                if (!_dragging) return;
                Point p = e.GetPosition(Container.Parent as IInputElement);
                Canvas.SetLeft(Container, Math.Max(0, _startLeft + (p.X - _startMouse.X)));
                Canvas.SetTop(Container, Math.Max(0, _startTop + (p.Y - _startMouse.Y)));
            };
            Container.MouseLeftButtonUp += (s, e) =>
            {
                _dragging = false;
                Container.ReleaseMouseCapture();
            };

            handle.MouseLeftButtonDown += (s, e) =>
            {
                _resizing = true;
                _startMouse = e.GetPosition(Container.Parent as IInputElement);
                _startW = Container.Width;
                _startH = Container.Height;
                handle.CaptureMouse();
                e.Handled = true;
            };
            handle.MouseMove += (s, e) =>
            {
                if (!_resizing) return;
                Point p = e.GetPosition(Container.Parent as IInputElement);
                Container.Width = Math.Max(80, _startW + (p.X - _startMouse.X));
                Container.Height = Math.Max(60, _startH + (p.Y - _startMouse.Y));
            };
            handle.MouseLeftButtonUp += (s, e) =>
            {
                _resizing = false;
                handle.ReleaseMouseCapture();
            };
        }

        public NormalizedRect ToNormalized(double canvasW, double canvasH) => new()
        {
            X = Math.Clamp(Canvas.GetLeft(Container) / canvasW, 0, 0.95),
            Y = Math.Clamp(Canvas.GetTop(Container) / canvasH, 0, 0.95),
            W = Math.Clamp(Container.Width / canvasW, 0.05, 1.0),
            H = Math.Clamp(Container.Height / canvasH, 0.05, 1.0),
        };
    }
}
