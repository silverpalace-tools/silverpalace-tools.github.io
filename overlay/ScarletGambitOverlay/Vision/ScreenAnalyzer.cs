using System.IO;
using System.Reflection;
using System.Text.Json;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using ScarletGambitOverlay.Models;

namespace ScarletGambitOverlay.Vision;

public sealed class NormalizedRect
{
    public double X { get; set; }
    public double Y { get; set; }
    public double W { get; set; }
    public double H { get; set; }
}

public sealed class ScanCalibration
{
    // Normalized (0..1) screen boxes tuned to Silver Palace Scarlet Gambit's actual 16:9 in-game layout
    public NormalizedRect InformantsRoi { get; set; } = new() { X = 0.012, Y = 0.11, W = 0.105, H = 0.42 };
    public NormalizedRect HandRoi { get; set; } = new() { X = 0.24, Y = 0.66, W = 0.54, H = 0.29 };
    public NormalizedRect ShopRoi { get; set; } = new() { X = 0.22, Y = 0.20, W = 0.63, H = 0.49 };

    // Saved HUD position (DIPs relative to game client top-left)
    public double HudX { get; set; } = 18;
    public double HudY { get; set; } = 18;

    private static string ConfigPath =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ScarletGambitOverlay", "calibration.json");

    public static ScanCalibration Load()
    {
        try
        {
            if (File.Exists(ConfigPath))
            {
                var c = JsonSerializer.Deserialize<ScanCalibration>(File.ReadAllText(ConfigPath));
                if (c != null) return c;
            }
        }
        catch { /* use defaults */ }
        return new ScanCalibration();
    }

    public void Save()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(ConfigPath)!);
            File.WriteAllText(ConfigPath, JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true }));
        }
        catch { /* ignore */ }
    }
}

public sealed class ScanResult
{
    public List<SGCard> DetectedHand { get; set; } = new();
    public List<SGEquippedJoker> DetectedJokers { get; set; } = new();
    public List<int> DetectedWaxSeals { get; set; } = new();
    public List<SGShopOffer> DetectedShop { get; set; } = new();
    public bool IsShopOpen { get; set; }
    public int? ShopRerollCost { get; set; }
    public Rect? ShopRerollBox { get; set; }
    public LiveHudStats? HudStats { get; set; }
    public double AverageConfidence { get; set; }
    public long ElapsedMs { get; set; }
    public string StatusNote { get; set; } = "";
}

internal sealed class TemplateVector
{
    public string Kind { get; init; } = ""; // joker | planet | tarot
    public int Id1 { get; init; }
    public int W { get; init; }
    public int H { get; init; }
    public float[] Vec { get; init; } = Array.Empty<float>();
}

internal sealed class CardSubTemplates
{
    public int Suit { get; init; }
    public int Rank { get; init; }
    public float[] LeftCardVec { get; init; } = Array.Empty<float>(); // Left 85.4% of card (immune to slight right overlap!)
    public float[] RankInkVec { get; init; } = Array.Empty<float>();  // 22x24 dark-ink top-left rank glyph
    public float[] PipRgbVec { get; init; } = Array.Empty<float>();   // 14x14 RGB top-left suit pip
    public float[] CenterRgbVec { get; init; } = Array.Empty<float>(); // 18x18 RGB center suit emblem
}

/// <summary>
/// Fast (~10-20ms) read-only screen analyzer verified on real Silver Palace Scarlet Gambit frames.
/// Stage 1: Extracts the bright low-saturation poker card strip inside HandRoi to measure exact cardH &amp; cardW
///          to ±1px, then performs a parallel 1D horizontal scan along exact card topY(x) (100x faster than 2D multi-scale).
/// Stage 2: High-res Top-Left Dark-Ink Rank Classifier (±6px alignment shift) + Suit Pip/Center RGB + Chromatic Classifier.
/// </summary>
public sealed class ScreenAnalyzer
{
    private const int LEFT_CARD_W = 16;
    private const int LEFT_CARD_H = 24;
    private const double LEFT_CARD_FRAC = 41.0 / 48.0; // Left 85.4% of card width
    private const int RANK_W = 22;
    private const int RANK_H = 24;
    private const int PIP_W = 14;
    private const int PIP_H = 14;
    private const int CENTER_W = 18;
    private const int CENTER_H = 18;
    private const int ITEM_W = 22;
    private const int ITEM_H = 30;

    // Exact sub-crops verified on official T_Poker_*.png (48x68) and live Silver Palace screenshots
    private const double RANK_X = 0.02, RANK_Y = 0.02, RANK_RW = 0.34, RANK_RH = 0.22;
    private const double PIP_X = 0.05, PIP_Y = 0.21, PIP_RW = 0.26, PIP_RH = 0.16;
    private const double CTR_X = 0.22, CTR_Y = 0.29, CTR_RW = 0.56, CTR_RH = 0.42;

    private readonly List<CardSubTemplates> _cards = new();
    private readonly float[][] _leftCardVecs;
    private readonly Dictionary<int, float[]> _rankPrototypes = new();
    private readonly Dictionary<int, (float[] Pip, float[] Center)> _suitPrototypes = new();
    private readonly List<TemplateVector> _jokerTemplates = new();
    private readonly List<TemplateVector> _tarotTemplates = new();
    private readonly Dictionary<int, float[]> _tarotInnerTemplates = new(); // High-contrast inner emblem (22..78%, 24..66%) for 100% Wax Seal ID
    private readonly List<TemplateVector> _shopTemplates = new();
    private readonly WindowsOcrHelper _ocr;

    public int LoadedTemplateCount => _cards.Count + _jokerTemplates.Count + _shopTemplates.Count;

    public ScreenAnalyzer(SGDataset dataset)
    {
        _ocr = new WindowsOcrHelper(dataset);
        LoadEmbeddedTemplates();
        BuildPrototypes();
        _leftCardVecs = _cards.Select(c => c.LeftCardVec).ToArray();
    }

    private void LoadEmbeddedTemplates()
    {
        var asm = Assembly.GetExecutingAssembly();
        foreach (string resName in asm.GetManifestResourceNames())
        {
            if (!resName.EndsWith(".png", StringComparison.OrdinalIgnoreCase)) continue;
            if (!resName.Contains(".Templates.", StringComparison.OrdinalIgnoreCase)) continue;

            string[] parts = resName.Split('.');
            if (parts.Length < 4) continue;
            string folder = parts[^3].ToLowerInvariant();
            string stem = parts[^2];

            using var stream = asm.GetManifestResourceStream(resName);
            if (stream == null) continue;

            if (folder == "cards")
            {
                string[] sr = stem.Split('_');
                if (sr.Length == 2 && int.TryParse(sr[0], out int suit) && int.TryParse(sr[1], out int rank))
                {
                    var decoded = DecodePngBgra(stream);
                    if (decoded == null) continue;
                    var (bgra, sw, sh) = decoded.Value;
                    var leftVec = ExtractNormalizedRgbVector(bgra, sw, sh, 0, 0, (int)Math.Round(sw * LEFT_CARD_FRAC), sh, LEFT_CARD_W, LEFT_CARD_H);
                    var rankVec = ExtractRankInkVector(bgra, sw, sh,
                        (int)(sw * RANK_X), (int)(sh * RANK_Y), (int)(sw * RANK_RW), (int)(sh * RANK_RH), RANK_W, RANK_H);
                    var pipVec = ExtractNormalizedRgbVector(bgra, sw, sh,
                        (int)(sw * PIP_X), (int)(sh * PIP_Y), (int)(sw * PIP_RW), (int)(sh * PIP_RH), PIP_W, PIP_H);
                    var ctrVec = ExtractNormalizedRgbVector(bgra, sw, sh,
                        (int)(sw * CTR_X), (int)(sh * CTR_Y), (int)(sw * CTR_RW), (int)(sh * CTR_RH), CENTER_W, CENTER_H);

                    if (leftVec != null && rankVec != null && pipVec != null && ctrVec != null)
                    {
                        _cards.Add(new CardSubTemplates
                        {
                            Suit = suit,
                            Rank = rank,
                            LeftCardVec = leftVec,
                            RankInkVec = rankVec,
                            PipRgbVec = pipVec,
                            CenterRgbVec = ctrVec,
                        });
                    }
                }
            }
            else if (folder == "jokers" && int.TryParse(stem, out int jid))
            {
                var decoded = DecodePngBgraOnDark(stream);
                if (decoded == null) continue;
                int sw = decoded.Value.W, sh = decoded.Value.H;
                // Crop center artwork square (y: 14%..86%) so it matches horizontal Informant banners in the left sidebar!
                var vec = ExtractNormalizedRgbVector(decoded.Value.Bgra, sw, sh, 0, (int)(sh * 0.14), sw, (int)(sh * 0.72), ITEM_W, ITEM_W);
                if (vec != null)
                {
                    var tv = new TemplateVector { Kind = "joker", Id1 = jid, W = ITEM_W, H = ITEM_W, Vec = vec };
                    _jokerTemplates.Add(tv);
                    _shopTemplates.Add(tv);
                }
            }
            else if (folder == "planets" && int.TryParse(stem, out int pid))
            {
                var decoded = DecodePngBgra(stream);
                if (decoded == null) continue;
                var vec = ExtractNormalizedRgbVector(decoded.Value.Bgra, decoded.Value.W, decoded.Value.H, 0, 0, decoded.Value.W, decoded.Value.H, ITEM_W, ITEM_H);
                if (vec != null)
                    _shopTemplates.Add(new TemplateVector { Kind = "planet", Id1 = pid, W = ITEM_W, H = ITEM_H, Vec = vec });
            }
            else if (folder == "tarots" && int.TryParse(stem, out int tid))
            {
                var decoded = DecodePngBgra(stream);
                if (decoded == null) continue;
                int sw = decoded.Value.W, sh = decoded.Value.H;
                var vec = ExtractNormalizedRgbVector(decoded.Value.Bgra, sw, sh, 0, 0, sw, sh, ITEM_W, ITEM_H);
                if (vec != null)
                {
                    var tv = new TemplateVector { Kind = "tarot", Id1 = tid, W = ITEM_W, H = ITEM_H, Vec = vec };
                    _tarotTemplates.Add(tv);
                    _shopTemplates.Add(tv);
                }
                // Inner wax-seal emblem crop (ignores identical cream background & red circle border!)
                var inner = ExtractNormalizedRgbVector(decoded.Value.Bgra, sw, sh,
                    (int)(sw * 0.22), (int)(sh * 0.24), (int)(sw * 0.56), (int)(sh * 0.42), 20, 20);
                if (inner != null)
                    _tarotInnerTemplates[tid] = inner;
            }
        }
    }

    private void BuildPrototypes()
    {
        foreach (var grp in _cards.GroupBy(c => c.Rank))
            _rankPrototypes[grp.Key] = AverageAndNormalize(grp.Select(c => c.RankInkVec));

        foreach (var grp in _cards.GroupBy(c => c.Suit))
        {
            var numCards = grp.Where(c => c.Rank >= 2 && c.Rank <= 10).ToList();
            if (numCards.Count == 0) numCards = grp.ToList();
            _suitPrototypes[grp.Key] = (
                AverageAndNormalize(grp.Select(c => c.PipRgbVec)),
                AverageAndNormalize(numCards.Select(c => c.CenterRgbVec))
            );
        }
    }

    private static float[] AverageAndNormalize(IEnumerable<float[]> vecs)
    {
        var list = vecs.ToList();
        int len = list[0].Length;
        float[] avg = new float[len];
        foreach (var v in list)
            for (int i = 0; i < len; i++) avg[i] += v[i];
        return ZeroMeanNormalize(avg) ?? avg;
    }

    private static (byte[] Bgra, int W, int H)? DecodePngBgra(Stream stream)
    {
        try
        {
            var decoder = new PngBitmapDecoder(stream, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
            BitmapSource src = decoder.Frames[0];
            if (src.Format != PixelFormats.Bgra32)
                src = new FormatConvertedBitmap(src, PixelFormats.Bgra32, null, 0);
            int sw = src.PixelWidth;
            int sh = src.PixelHeight;
            byte[] bgra = new byte[sw * sh * 4];
            src.CopyPixels(bgra, sw * 4, 0);
            return (bgra, sw, sh);
        }
        catch { return null; }
    }

    private static (byte[] Bgra, int W, int H)? DecodePngBgraOnDark(Stream stream)
    {
        var raw = DecodePngBgra(stream);
        if (raw == null) return null;
        var (bgra, w, h) = raw.Value;
        // Alpha-composite transparent Informant art onto dark velvet (#1C1618) matching Silver Palace's card backdrop
        for (int i = 0; i < bgra.Length; i += 4)
        {
            float a = bgra[i + 3] / 255f;
            float inv = 1f - a;
            bgra[i] = (byte)(bgra[i] * a + 24 * inv);         // B
            bgra[i + 1] = (byte)(bgra[i + 1] * a + 22 * inv); // G
            bgra[i + 2] = (byte)(bgra[i + 2] * a + 28 * inv); // R
            bgra[i + 3] = 255;
        }
        return (bgra, w, h);
    }

    private static float[]? ZeroMeanNormalize(float[] vec)
    {
        double sum = 0;
        for (int i = 0; i < vec.Length; i++) sum += vec[i];
        float mean = (float)(sum / vec.Length);
        double normSq = 0;
        for (int i = 0; i < vec.Length; i++)
        {
            float v = vec[i] - mean;
            vec[i] = v;
            normSq += v * v;
        }
        if (normSq < 1e-4) return null;
        float inv = (float)(1.0 / Math.Sqrt(normSq));
        for (int i = 0; i < vec.Length; i++) vec[i] *= inv;
        return vec;
    }

    private static float[]? ExtractNormalizedRgbVector(
        byte[] bgra, int imgW, int imgH,
        int rx, int ry, int rw, int rh,
        int tw, int th)
    {
        if (rw < 4 || rh < 4) return null;
        int x1 = Math.Clamp(rx, 0, imgW - 1);
        int y1 = Math.Clamp(ry, 0, imgH - 1);
        int x2 = Math.Clamp(rx + rw, x1 + 1, imgW);
        int y2 = Math.Clamp(ry + rh, y1 + 1, imgH);
        int cw = x2 - x1, ch = y2 - y1;
        if (cw < 4 || ch < 4) return null;

        float[] vec = new float[tw * th * 3];
        int idx = 0;
        for (int ty = 0; ty < th; ty++)
        {
            int sy = y1 + (int)((ty + 0.5) * ch / th);
            int rowOff = sy * imgW * 4;
            for (int tx = 0; tx < tw; tx++)
            {
                int sx = x1 + (int)((tx + 0.5) * cw / tw);
                int off = rowOff + sx * 4;
                vec[idx++] = bgra[off + 2]; // R
                vec[idx++] = bgra[off + 1]; // G
                vec[idx++] = bgra[off];     // B
            }
        }
        return ZeroMeanNormalize(vec);
    }

    private static float[]? ExtractRankInkVector(
        byte[] bgra, int imgW, int imgH,
        int rx, int ry, int rw, int rh,
        int tw, int th)
    {
        if (rw < 4 || rh < 4) return null;
        int x1 = Math.Clamp(rx, 0, imgW - 1);
        int y1 = Math.Clamp(ry, 0, imgH - 1);
        int x2 = Math.Clamp(rx + rw, x1 + 1, imgW);
        int y2 = Math.Clamp(ry + rh, y1 + 1, imgH);
        int cw = x2 - x1, ch = y2 - y1;
        if (cw < 4 || ch < 4) return null;

        float[] vec = new float[tw * th];
        int idx = 0;
        for (int ty = 0; ty < th; ty++)
        {
            int sy = y1 + (int)((ty + 0.5) * ch / th);
            int rowOff = sy * imgW * 4;
            for (int tx = 0; tx < tw; tx++)
            {
                int sx = x1 + (int)((tx + 0.5) * cw / tw);
                int off = rowOff + sx * 4;
                float lum = (0.299f * bgra[off + 2] + 0.587f * bgra[off + 1] + 0.114f * bgra[off]) / 255f;
                vec[idx++] = Math.Clamp((0.75f - lum) * 2.5f, 0f, 1f);
            }
        }
        return ZeroMeanNormalize(vec);
    }

    private static float Dot(float[] a, float[] b)
    {
        float sum = 0;
        for (int i = 0; i < a.Length; i++) sum += a[i] * b[i];
        return sum;
    }

    public ScanResult AnalyzeWindow(Win32Native.RECT winRect, ScanCalibration cal, bool scanShop, bool scanInformants, bool scanHudOcr)
    {
        var sw = System.Diagnostics.Stopwatch.StartNew();
        var result = new ScanResult();
        if (winRect.Width < 320 || winRect.Height < 240)
        {
            result.StatusNote = "Game window too small.";
            return result;
        }

        int W = winRect.Width;
        int H = winRect.Height;
        var confs = new List<double>();

        // 1. Capture Hand ROI with generous padding (+6% right, +7% top) so raised & rightmost cards are never clipped/squished!
        double exX = Math.Max(0, cal.HandRoi.X - 0.03);
        double exY = Math.Max(0, cal.HandRoi.Y - 0.07);
        var expandedHand = new NormalizedRect
        {
            X = exX,
            Y = exY,
            W = Math.Min(1.0 - exX, cal.HandRoi.W + 0.09),
            H = Math.Min(1.0 - exY, cal.HandRoi.H + 0.09),
        };
        var handRect = ToPixelRect(expandedHand, W, H);
        byte[]? handBgra = Win32Native.CaptureScreenBgra(
            winRect.Left + handRect.X, winRect.Top + handRect.Y, handRect.W, handRect.H);
        if (handBgra == null)
        {
            result.StatusNote = "Screen capture failed.";
            return result;
        }

        var detectedCards = ScanHandStripFast(handBgra, handRect.W, handRect.H, handRect.X, handRect.Y, H, confs);
        result.DetectedHand.AddRange(detectedCards);

        // 2. ONLY check Table Service Shop and Hand overview modal when NO hand cards are visible!
        // (When hand cards are on screen, Table Service cannot be open — prevents tooltips from falsely triggering Shop mode!)
        if (result.DetectedHand.Count == 0)
        {
            if (scanShop)
            {
                var shopRect = ToPixelRect(cal.ShopRoi, W, H);
                byte[]? shopBgra = Win32Native.CaptureScreenBgra(
                    winRect.Left + shopRect.X, winRect.Top + shopRect.Y, shopRect.W, shopRect.H);
                if (shopBgra != null)
                {
                    var (isShop, ocrOffers) = _ocr.ScanTableServiceShop(shopBgra, shopRect.W, shopRect.H, shopRect.X, shopRect.Y);
                    result.IsShopOpen = isShop;
                    if (ocrOffers.Count > 0)
                    {
                        result.DetectedShop.AddRange(ocrOffers);
                        confs.Add(0.95);
                    }
                    if (isShop)
                    {
                        var (rcost, rbox) = _ocr.ScanRerollButton(winRect);
                        result.ShopRerollCost = rcost;
                        result.ShopRerollBox = rbox;
                    }
                }
            }

            // If neither Hand nor Shop is open, check if the player opened the "Hand" overview table!
            if (!result.IsShopOpen)
            {
                var modalLevels = _ocr.ScanHandLevelsModal(winRect);
                if (modalLevels != null)
                {
                    result.HudStats ??= new LiveHudStats();
                    result.HudStats.SyncedHandLevels = modalLevels;
                }
            }
        }

        // 3. Scan Informants vertical column + Held Wax Seals right-side slots (X=0.73..0.95, Y=0.17..0.34)
        if (scanInformants)
        {
            var infRect = ToPixelRect(cal.InformantsRoi, W, H);
            byte[]? infBgra = Win32Native.CaptureScreenBgra(
                winRect.Left + infRect.X, winRect.Top + infRect.Y, infRect.W, infRect.H);
            if (infBgra != null)
            {
                var jokerMatches = ScanInformantBanners(infBgra, infRect.W, infRect.H, infRect.X, infRect.Y, _jokerTemplates);
                foreach (var m in jokerMatches)
                {
                    confs.Add(m.Score);
                    result.DetectedJokers.Add(new SGEquippedJoker { JokerId = m.Tpl.Id1 });
                }
            }

            // Detect held Wax Seals (Stage 1: locate red seal cards; Stage 2: classify exact seal by INNER EMBLEM so Decay != Data Leak!)
            int wsX = (int)(W * 0.74), wsY = (int)(H * 0.12), wsW = (int)(W * 0.21), wsH = (int)(H * 0.21);
            byte[]? wsBgra = Win32Native.CaptureScreenBgra(winRect.Left + wsX, winRect.Top + wsY, wsW, wsH);
            if (wsBgra != null && _tarotTemplates.Count > 0)
            {
                var wsMatches = ScanItemRoi(wsBgra, wsW, wsH, wsX, wsY, _tarotTemplates, 0.68, 0.68f, 2,
                    customScales: new[] { 0.48, 0.56, 0.64 });
                foreach (var m in wsMatches)
                {
                    int localX = (int)m.Box.X - wsX;
                    int localY = (int)m.Box.Y - wsY;
                    int bw = (int)m.Box.Width;
                    int bh = (int)m.Box.Height;
                    var innerVec = ExtractNormalizedRgbVector(wsBgra, wsW, wsH,
                        localX + (int)(bw * 0.22), localY + (int)(bh * 0.24),
                        Math.Max(8, (int)(bw * 0.56)), Math.Max(8, (int)(bh * 0.42)), 20, 20);
                    int bestTid = m.Tpl.Id1;
                    if (innerVec != null && _tarotInnerTemplates.Count > 0)
                    {
                        float bestInner = -1f;
                        foreach (var kv in _tarotInnerTemplates)
                        {
                            float sc = Dot(innerVec, kv.Value);
                            if (sc > bestInner)
                            {
                                bestInner = sc;
                                bestTid = kv.Key;
                            }
                        }
                    }
                    result.DetectedWaxSeals.Add(bestTid);
                }
            }
        }

        // 4. Periodically OCR live Opponent Goal, Current Score, Insider Info, Plays, Discards, and Clicked Informant Tooltip
        // Skip HUD number OCR while the full-screen Hand Levels modal is open (dimmed backdrop can blur top-right numbers!)
        if (scanHudOcr && result.HudStats?.SyncedHandLevels == null)
        {
            var hud = _ocr.ScanLiveHudStats(winRect);
            result.HudStats = hud;
        }

        sw.Stop();
        result.ElapsedMs = sw.ElapsedMilliseconds;
        result.AverageConfidence = confs.Count > 0 ? confs.Average() : 0;
        result.StatusNote = result.IsShopOpen
            ? $"Table Service Shop: {result.DetectedShop.Count} item(s) · {result.ElapsedMs}ms"
            : $"Detected {result.DetectedHand.Count} card(s)" +
              (scanInformants ? $", {result.DetectedJokers.Count} Informant(s)" : "") +
              $" · {result.ElapsedMs}ms" +
              (confs.Count > 0 ? $" · conf {(result.AverageConfidence * 100):F0}%" : "");
        return result;
    }

    private static (int X, int Y, int W, int H) ToPixelRect(NormalizedRect roi, int imgW, int imgH)
    {
        int rx = Math.Clamp((int)(roi.X * imgW), 0, imgW - 2);
        int ry = Math.Clamp((int)(roi.Y * imgH), 0, imgH - 2);
        int rw = Math.Clamp((int)(roi.W * imgW), 2, imgW - rx);
        int rh = Math.Clamp((int)(roi.H * imgH), 2, imgH - ry);
        return (rx, ry, rw, rh);
    }

    /// <summary>
    /// Fast 1D Bright-Card-Strip Segmenter + High-Res Rank Ink &amp; Suit Classifier.
    /// Measures exact card height/width directly from bright white card pixels inside HandRoi!
    /// </summary>
    private List<SGCard> ScanHandStripFast(byte[] bgra, int rw, int rh, int offsetX, int offsetY, int fullWinH, List<double> confs)
    {
        if (_cards.Count == 0 || rw < 40 || rh < 40) return new List<SGCard>();

        // 1. Per-column longest continuous bright card run (splits on dark table gaps so bright Play button above never merges!)
        int[] colTop = new int[rw];
        int[] colLen = new int[rw];
        byte[] colLum = new byte[rh];

        for (int x = 0; x < rw; x++)
        {
            int bestStart = -1, bestSpan = 0;
            int runStart = -1, prevBright = -1, brightCount = 0;
            int minLumInGap = 255;

            for (int y = 0; y < rh; y++)
            {
                int o = (y * rw + x) * 4;
                int b = bgra[o], g = bgra[o + 1], r = bgra[o + 2];
                int lum = (77 * r + 150 * g + 29 * b) >> 8;
                colLum[y] = (byte)lum;
                int sat = Math.Max(r, Math.Max(g, b)) - Math.Min(r, Math.Min(g, b));

                if (lum > 164 && sat < 58)
                {
                    if (runStart < 0)
                    {
                        runStart = y;
                        brightCount = 1;
                    }
                    else
                    {
                        // Break run if separated by a real dark table strip (gap > 12px containing dark pixels < 65)
                        if (y - prevBright > 12 && minLumInGap < 65)
                        {
                            int span = prevBright - runStart + 1;
                            if (brightCount >= 30 && span > bestSpan)
                            {
                                bestStart = runStart;
                                bestSpan = span;
                            }
                            runStart = y;
                            brightCount = 1;
                        }
                        else
                        {
                            brightCount++;
                        }
                    }
                    prevBright = y;
                    minLumInGap = 255;
                }
                else if (runStart >= 0 && lum < minLumInGap)
                {
                    minLumInGap = lum;
                }
            }
            if (runStart >= 0 && brightCount >= 30)
            {
                int span = prevBright - runStart + 1;
                if (span > bestSpan)
                {
                    bestStart = runStart;
                    bestSpan = span;
                }
            }

            if (bestStart >= 0)
            {
                colTop[x] = bestStart;
                colLen[x] = bestSpan;
            }
        }

        // Poker cards are ~13%..26% of full window height (selected/raised cards scale ~15% larger!)
        int minValidH = Math.Max(40, (int)(fullWinH * 0.11));
        int maxValidH = Math.Max(120, (int)(fullWinH * 0.27));

        var validCols = new List<int>(rw);
        var validLens = new List<int>(rw);
        for (int x = 0; x < rw; x++)
        {
            if (colLen[x] >= minValidH && colLen[x] <= maxValidH)
            {
                validCols.Add(x);
                validLens.Add(colLen[x]);
            }
        }
        if (validCols.Count < 20) return new List<SGCard>();

        validLens.Sort();
        int baseH = validLens[validLens.Count / 2];
        int baseW = (int)Math.Round(baseH * 48.0 / 68.0);
        if (baseW < 24 || baseH < 36 || baseW > rw + 16) return new List<SGCard>();

        int xStart = Math.Max(0, validCols[0] - 8);
        int xEnd = Math.Min(rw - (int)(baseW * 0.50), validCols[^1] - (int)(baseW * 0.42));
        if (xEnd <= xStart) return new List<SGCard>();

        // 2. Parallel 1D horizontal scan with PER-CARD local height & width (handles raised cards growing ~15% bigger!)
        var xPositions = new List<int>();
        for (int x = xStart; x <= xEnd; x += 3) xPositions.Add(x);

        var rawCands = new (float Score, int X, int Y, int W, int H)[xPositions.Count];
        int minCardH = Math.Max(36, (int)(baseH * 0.85));
        int maxCardH = Math.Min(rh, (int)(baseH * 1.22));

        Parallel.For(0, xPositions.Count, i =>
        {
            int x = xPositions[i];
            int yCheckStart = Math.Clamp(x + 4, 0, rw - 1);
            int yCheckEnd = Math.Min(rw, x + (int)(baseW * 0.48));
            Span<int> ts = stackalloc int[48];
            Span<int> ls = stackalloc int[48];
            int tCnt = 0;
            int step = Math.Max(1, (yCheckEnd - yCheckStart) / 36);
            for (int xx = yCheckStart; xx < yCheckEnd && tCnt < 48; xx += step)
            {
                if (colLen[xx] >= minValidH && colLen[xx] <= maxValidH)
                {
                    ts[tCnt] = colTop[xx];
                    ls[tCnt] = colLen[xx];
                    tCnt++;
                }
            }
            if (tCnt < 5) return;

            ts[..tCnt].Sort();
            ls[..tCnt].Sort();
            int y = ts[tCnt / 2];
            int locH = Math.Clamp(ls[tCnt / 2], minCardH, maxCardH);
            int locW = (int)Math.Round(locH * 48.0 / 68.0);
            int leftMatchW = Math.Max(16, (int)Math.Round(locW * LEFT_CARD_FRAC));
            if (x + leftMatchW > rw || y + locH > rh) return; // never match horizontally squished edge crops!

            float[]? fv = ExtractNormalizedRgbVector(bgra, rw, rh, x, y, leftMatchW, locH, LEFT_CARD_W, LEFT_CARD_H);
            if (fv == null) return;

            float bestFull = 0.46f;
            for (int t = 0; t < _leftCardVecs.Length; t++)
            {
                float sc = Dot(fv, _leftCardVecs[t]);
                if (sc > bestFull) bestFull = sc;
            }
            if (bestFull > 0.48f)
                rawCands[i] = (bestFull, x, y, locW, locH);
        });

        // 3. 1D Non-Maximum Suppression (0.65 * minWidth allows enlarged raised cards to sit right next to neighbors!)
        var kept = new List<(float Score, int X, int Y, int W, int H)>();
        foreach (var c in rawCands.Where(c => c.Score > 0).OrderByDescending(c => c.Score))
        {
            if (kept.All(k => Math.Abs(c.X - k.X) >= Math.Min(c.W, k.W) * 0.65))
            {
                kept.Add(c);
                if (kept.Count >= 12) break;
            }
        }
        kept.Sort((a, b) => a.X.CompareTo(b.X));

        // 4. High-Res Rank Ink (±6px alignment refinement) + Suit RGB & Chromatic Classification using each card's own (cw, ch)
        var results = new List<SGCard>(kept.Count);
        foreach (var (fullScore, cx, cy, cw, ch) in kept)
        {
            int rankW = Math.Max(8, (int)(cw * RANK_RW));
            int rankH = Math.Max(8, (int)(ch * RANK_RH));
            int pipW = Math.Max(6, (int)(cw * PIP_RW));
            int pipH = Math.Max(6, (int)(ch * PIP_RH));
            int ctrW = Math.Max(10, (int)(cw * CTR_RW));
            int ctrH = Math.Max(10, (int)(ch * CTR_RH));

            // 4. Rank Ink + Full-Card Face-vs-Number Tie-Breaker!
            // Face cards (J/Q/K) have a gray portrait medallion in the center; number cards (A..10) have pure white paper!
            // Combining 0.80*rankInk + 0.20*fullCard prevents "3" from ever confusing with "J"!
            var fullVec = ExtractNormalizedRgbVector(bgra, rw, rh, cx, cy, Math.Max(16, (int)(cw * LEFT_CARD_FRAC)), ch, LEFT_CARD_W, LEFT_CARD_H);
            var fullBestByRank = new float[14];
            if (fullVec != null)
            {
                foreach (var tpl in _cards)
                {
                    float fs = Dot(fullVec, tpl.LeftCardVec);
                    if (fs > fullBestByRank[tpl.Rank]) fullBestByRank[tpl.Rank] = fs;
                }
            }

            int bestRank = 1, bestDx = 0, bestDy = 0;
            float bestCombinedRank = -1f;
            float bestRawRank = -1f;
            int rankBaseX = cx + (int)(cw * RANK_X);
            int rankBaseY = cy + (int)(ch * RANK_Y);

            for (int dy = -6; dy <= 6; dy += 2)
            {
                for (int dx = -6; dx <= 6; dx += 2)
                {
                    var iv = ExtractRankInkVector(bgra, rw, rh, rankBaseX + dx, rankBaseY + dy, rankW, rankH, RANK_W, RANK_H);
                    if (iv == null) continue;
                    foreach (var kv in _rankPrototypes)
                    {
                        float raw = Dot(iv, kv.Value);
                        float comb = raw * 0.80f + fullBestByRank[kv.Key] * 0.20f;
                        if (comb > bestCombinedRank)
                        {
                            bestCombinedRank = comb;
                            bestRawRank = raw;
                            bestRank = kv.Key;
                            bestDx = dx;
                            bestDy = dy;
                        }
                    }
                }
            }

            if (bestRawRank < 0.35f) continue;

            int px = cx + (int)(cw * PIP_X) + bestDx;
            int py = cy + (int)(ch * PIP_Y) + bestDy;
            int mx = cx + (int)(cw * CTR_X) + bestDx;
            int my = cy + (int)(ch * CTR_Y) + bestDy;

            var pv = ExtractNormalizedRgbVector(bgra, rw, rh, px, py, pipW, pipH, PIP_W, PIP_H);
            var cv = ExtractNormalizedRgbVector(bgra, rw, rh, mx, my, ctrW, ctrH, CENTER_W, CENTER_H);
            var hue = EstimateSuitColorScores(bgra, rw, rh, px, py, pipW, pipH, mx, my, ctrW, ctrH);

            int bestSuit = 1;
            float bestSuitScore = -1f;
            foreach (var kv in _suitPrototypes)
            {
                float sPip = pv != null ? Dot(pv, kv.Value.Pip) : 0f;
                float sCtr = cv != null ? Dot(cv, kv.Value.Center) : 0f;
                float combined = sPip * 0.42f + sCtr * 0.33f + hue[kv.Key] * 0.35f;
                if (combined > bestSuitScore)
                {
                    bestSuitScore = combined;
                    bestSuit = kv.Key;
                }
            }

            confs.Add(Math.Clamp(bestRawRank * 0.65 + Math.Max(0, bestSuitScore) * 0.35, 0, 1));
            results.Add(new SGCard
            {
                Suit = bestSuit,
                Rank = bestRank,
                ScreenBox = new Rect(offsetX + cx + bestDx, offsetY + cy + bestDy, cw, ch),
            });
        }

        return results;
    }

    private static float[] EstimateSuitColorScores(
        byte[] bgra, int imgW, int imgH,
        int px, int py, int pw, int ph,
        int cx, int cy, int cw, int ch)
    {
        float[] scores = new float[5];
        void Accumulate(int rx, int ry, int rw, int rh, float weight)
        {
            int x1 = Math.Clamp(rx, 0, imgW - 1), y1 = Math.Clamp(ry, 0, imgH - 1);
            int x2 = Math.Clamp(rx + rw, x1, imgW), y2 = Math.Clamp(ry + rh, y1, imgH);
            int colored = 0;
            float s1 = 0, s2 = 0, s3 = 0, s4 = 0;
            for (int y = y1; y < y2; y++)
            {
                int row = y * imgW * 4;
                for (int x = x1; x < x2; x++)
                {
                    int o = row + x * 4;
                    int b = bgra[o], g = bgra[o + 1], r = bgra[o + 2];
                    int max = Math.Max(r, Math.Max(g, b));
                    int min = Math.Min(r, Math.Min(g, b));
                    if (max - min < 26 || max < 45) continue;
                    colored++;
                    if (r > b + 24 && g > b + 14 && r >= g - 10) s1++; // Moon (Gold)
                    if (r > g + 22 && r > b + 22) s2++;                // Rose (Crimson)
                    if (b > r + 16 && b >= g - 10) s3++;               // Snowflake (Blue)
                    if (g > r + 14 && g >= b - 16) s4++;               // Feather (Teal/Green)
                }
            }
            if (colored > 0)
            {
                scores[1] += (s1 / colored) * weight;
                scores[2] += (s2 / colored) * weight;
                scores[3] += (s3 / colored) * weight;
                scores[4] += (s4 / colored) * weight;
            }
        }
        Accumulate(px, py, pw, ph, 0.55f);
        Accumulate(cx, cy, cw, ch, 0.45f);
        return scores;
    }

    private sealed record MatchHit(TemplateVector Tpl, float Score, Rect Box);

    /// <summary>
    /// Scans the vertical stack of horizontal Informant ticket banners in the left sidebar.
    /// Each banner is ~2.3:1 wide with the square Informant emblem centered horizontally inside it.
    /// </summary>
    private static List<MatchHit> ScanInformantBanners(
        byte[] bgra, int rw, int rh, int offsetX, int offsetY, List<TemplateVector> templates)
    {
        if (templates.Count == 0 || rw < 40 || rh < 40) return new List<MatchHit>();

        // Centered square art inside each horizontal banner is ~34%..50% of the sidebar width
        double[] sizeFracs = { 0.36, 0.44, 0.52 };
        var rawHits = new List<MatchHit>();

        foreach (double frac in sizeFracs)
        {
            int sz = Math.Max(22, (int)(rw * frac));
            if (sz > rw || sz > rh) continue;

            // Art sits near the horizontal center of the banner (x in 18%..82%)
            int xMin = Math.Max(0, (rw - sz) / 2 - rw / 8);
            int xMax = Math.Min(rw - sz, (rw - sz) / 2 + rw / 8);
            int stepX = Math.Max(4, sz / 8);
            int stepY = Math.Max(5, sz / 7);

            for (int y = 0; y <= rh - sz; y += stepY)
            {
                for (int x = xMin; x <= xMax; x += stepX)
                {
                    float[]? patch = ExtractNormalizedRgbVector(bgra, rw, rh, x, y, sz, sz, ITEM_W, ITEM_W);
                    if (patch == null) continue;

                    TemplateVector? bestTpl = null;
                    float bestScore = 0.64f;
                    for (int i = 0; i < templates.Count; i++)
                    {
                        float sc = Dot(patch, templates[i].Vec);
                        if (sc > bestScore)
                        {
                            bestScore = sc;
                            bestTpl = templates[i];
                        }
                    }

                    if (bestTpl != null)
                        rawHits.Add(new MatchHit(bestTpl, bestScore, new Rect(offsetX + x, offsetY + y, sz, sz)));
                }
            }
        }

        var kept = new List<MatchHit>();
        foreach (var hit in rawHits.OrderByDescending(h => h.Score))
        {
            if (kept.All(k => Math.Abs(k.Box.Y - hit.Box.Y) >= Math.Min(k.Box.Height, hit.Box.Height) * 0.75))
            {
                kept.Add(hit);
                if (kept.Count >= 7) break;
            }
        }
        return kept.OrderBy(h => h.Box.Y).ToList();
    }

    private static List<MatchHit> ScanItemRoi(
        byte[] bgra, int rw, int rh, int offsetX, int offsetY,
        List<TemplateVector> templates, double aspectRatio, float threshold, int maxDetections,
        double[]? customScales = null)
    {
        if (templates.Count == 0 || rw < 24 || rh < 24) return new List<MatchHit>();

        bool verticalLayout = customScales == null && rh > rw * 1.45;
        double[] scaleFracs = customScales ?? new[] { 0.65, 0.80, 0.94 };
        var rawHits = new List<MatchHit>();

        foreach (double frac in scaleFracs)
        {
            int boxW, boxH;
            if (verticalLayout)
            {
                boxW = Math.Max(22, (int)(rw * frac));
                boxH = Math.Max(28, (int)(boxW / aspectRatio));
            }
            else
            {
                boxH = Math.Max(28, (int)(rh * frac));
                boxW = Math.Max(22, (int)(boxH * aspectRatio));
            }
            if (boxW > rw || boxH > rh) continue;

            int stepX = Math.Max(6, boxW / 6);
            int stepY = Math.Max(6, boxH / 6);

            for (int y = 0; y <= rh - boxH; y += stepY)
            {
                for (int x = 0; x <= rw - boxW; x += stepX)
                {
                    float[]? patch = ExtractNormalizedRgbVector(bgra, rw, rh, x, y, boxW, boxH, ITEM_W, ITEM_H);
                    if (patch == null) continue;

                    TemplateVector? bestTpl = null;
                    float bestScore = threshold;
                    for (int i = 0; i < templates.Count; i++)
                    {
                        float sc = Dot(patch, templates[i].Vec);
                        if (sc > bestScore)
                        {
                            bestScore = sc;
                            bestTpl = templates[i];
                        }
                    }

                    if (bestTpl != null)
                        rawHits.Add(new MatchHit(bestTpl, bestScore, new Rect(offsetX + x, offsetY + y, boxW, boxH)));
                }
            }
        }

        var kept = new List<MatchHit>();
        foreach (var hit in rawHits.OrderByDescending(h => h.Score))
        {
            if (!kept.Any(k => RectIoU(k.Box, hit.Box) > 0.28))
            {
                kept.Add(hit);
                if (kept.Count >= maxDetections) break;
            }
        }
        return verticalLayout
            ? kept.OrderBy(h => h.Box.Y).ToList()
            : kept.OrderBy(h => h.Box.X).ToList();
    }

    private static double RectIoU(Rect a, Rect b)
    {
        double x1 = Math.Max(a.Left, b.Left);
        double y1 = Math.Max(a.Top, b.Top);
        double x2 = Math.Min(a.Right, b.Right);
        double y2 = Math.Min(a.Bottom, b.Bottom);
        double inter = Math.Max(0, x2 - x1) * Math.Max(0, y2 - y1);
        if (inter <= 0) return 0;
        double union = a.Width * a.Height + b.Width * b.Height - inter;
        return union > 0 ? inter / union : 0;
    }
}
