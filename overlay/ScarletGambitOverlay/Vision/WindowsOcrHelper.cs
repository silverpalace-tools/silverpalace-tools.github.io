using System.Runtime.InteropServices.WindowsRuntime;
using System.Text.RegularExpressions;
using System.Windows;
using ScarletGambitOverlay.Models;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;

namespace ScarletGambitOverlay.Vision;

public sealed class OcrWordBox
{
    public string Text { get; init; } = "";
    public Rect Bounds { get; init; }
}

public sealed class OcrLineBox
{
    public string Text { get; init; } = "";
    public Rect Bounds { get; init; }
    public List<OcrWordBox> Words { get; init; } = new();
}

public sealed class InspectedInformant
{
    public int JokerId { get; init; }
    public string Name { get; init; } = "";
    public int Edition { get; init; } // 0=Base, 1=Fear, 2=Cunning, 3=Delight, 4=Negative
}

public sealed class LiveHudStats
{
    public int? TargetScore { get; set; }
    public int? CurrentScore { get; set; }
    public int? HandsRemaining { get; set; }
    public int? DiscardsRemaining { get; set; }
    public int? Money { get; set; }
    public int? InformantCount { get; set; }
    public int? WaxSealCount { get; set; }
    public InspectedInformant? InspectedJoker { get; set; }
    public Dictionary<int, int>? SyncedHandLevels { get; set; }
}

/// <summary>
/// Zero-dependency native Windows 10/11 OCR wrapper (Windows.Media.Ocr.OcrEngine).
/// Reads Table Service shop item names &amp; prices with ~100% accuracy (even for Informants that share icon art)
/// and auto-syncs live Target Score, Current Score, Plays, Discards, and Insider Info.
/// </summary>
public sealed class WindowsOcrHelper
{
    private readonly ThreadLocal<OcrEngine?> _threadEngine;
    private readonly SGDataset _dataset;
    private readonly List<(string Kind, int Id, string Name, string NormName, int DefaultPrice)> _catalog = new();

    public bool IsAvailable => _threadEngine.Value != null;

    public WindowsOcrHelper(SGDataset dataset)
    {
        _dataset = dataset;
        _threadEngine = new ThreadLocal<OcrEngine?>(() =>
        {
            try
            {
                return OcrEngine.TryCreateFromLanguage(new Windows.Globalization.Language("en-US"))
                    ?? OcrEngine.TryCreateFromUserProfileLanguages();
            }
            catch
            {
                return null;
            }
        });

        foreach (var j in dataset.Jokers)
            _catalog.Add(("joker", j.Id, j.Name, Normalize(j.Name), j.BuyPrices.FirstOrDefault(5)));
        foreach (var p in dataset.Planets)
            _catalog.Add(("planet", p.Id, p.Name, Normalize(p.Name), p.BuyPrice));
        foreach (var t in dataset.Tarots)
            _catalog.Add(("tarot", t.Id, t.Name, Normalize(t.Name), t.BuyPrice));

        // Sort longest names first so multi-word names match before shorter substrings
        _catalog.Sort((a, b) => b.NormName.Length.CompareTo(a.NormName.Length));
    }

    public List<OcrLineBox> RecognizeBgra(byte[] bgra, int width, int height, bool upscale2x = false)
    {
        var output = new List<OcrLineBox>();
        var engine = _threadEngine.Value;
        if (engine == null || width < 16 || height < 16 || bgra.Length < width * height * 4)
            return output;

        try
        {
            byte[] src = bgra;
            int sw = width, sh = height;
            if (upscale2x)
            {
                // 2x nearest/bilinear upscale helps Windows OcrEngine read crisp single digits like "0" and "9"!
                sw = width * 2;
                sh = height * 2;
                src = new byte[sw * sh * 4];
                for (int y = 0; y < sh; y++)
                {
                    int sy = (y >> 1) * width * 4;
                    int dy = y * sw * 4;
                    for (int x = 0; x < sw; x++)
                    {
                        int so = sy + ((x >> 1) * 4);
                        int doff = dy + x * 4;
                        src[doff] = bgra[so];
                        src[doff + 1] = bgra[so + 1];
                        src[doff + 2] = bgra[so + 2];
                        src[doff + 3] = 255;
                    }
                }
            }

            using var bmp = new SoftwareBitmap(BitmapPixelFormat.Bgra8, sw, sh, BitmapAlphaMode.Ignore);
            bmp.CopyFromBuffer(src.AsBuffer());
            var result = engine.RecognizeAsync(bmp).AsTask().GetAwaiter().GetResult();
            double inv = upscale2x ? 0.5 : 1.0;
            foreach (var line in result.Lines)
            {
                if (string.IsNullOrWhiteSpace(line.Text) || line.Words.Count == 0) continue;
                double minX = double.MaxValue, minY = double.MaxValue, maxX = 0, maxY = 0;
                var words = new List<OcrWordBox>(line.Words.Count);
                foreach (var w in line.Words)
                {
                    var r = w.BoundingRect;
                    double rx = r.X * inv, ry = r.Y * inv, rw = r.Width * inv, rh = r.Height * inv;
                    if (rx < minX) minX = rx;
                    if (ry < minY) minY = ry;
                    if (rx + rw > maxX) maxX = rx + rw;
                    if (ry + rh > maxY) maxY = ry + rh;
                    words.Add(new OcrWordBox { Text = w.Text, Bounds = new Rect(rx, ry, Math.Max(1, rw), Math.Max(1, rh)) });
                }
                output.Add(new OcrLineBox
                {
                    Text = line.Text.Trim(),
                    Bounds = new Rect(minX, minY, Math.Max(1, maxX - minX), Math.Max(1, maxY - minY)),
                    Words = words,
                });
            }
        }
        catch
        {
            // ignore transient OCR failures
        }
        return output;
    }

    /// <summary>
    /// Scans the Table Service Shop ROI using Windows OCR and matches exact Informant/Lager/Wax Seal names &amp; prices.
    /// </summary>
    public (bool IsShopOpen, List<SGShopOffer> Offers) ScanTableServiceShop(
        byte[] shopBgra, int rw, int rh, int offsetX, int offsetY)
    {
        var offers = new List<SGShopOffer>();
        var lines = RecognizeBgra(shopBgra, rw, rh);
        if (lines.Count == 0) return (false, offers);

        bool hasShopKeyword = lines.Any(l =>
        {
            string n = Normalize(l.Text);
            return n.Contains("tableservice") || n.Contains("purchase") || n.Contains("reroll");
        });

        // Match each OCR line against our exact 99-item catalog (72 Informants + 9 Lagers + 18 Wax Seals)
        var matched = new List<(string Kind, int Id, string Name, int DefaultPrice, Rect LineBox)>();
        var seen = new HashSet<string>();

        foreach (var line in lines)
        {
            // Check BOTH the full line AND individual contiguous word spans (handles Windows OCR merging left+right shop columns onto one line!)
            string normLine = Normalize(line.Text);
            if (normLine.Length < 3) continue;

            var hit = MatchCatalogItem(normLine);
            if (hit != null)
            {
                string key = $"{hit.Value.Kind}_{hit.Value.Id}";
                if (seen.Add(key))
                {
                    Rect tightBox = FindMatchedWordsBounds(line, hit.Value.Name) ?? line.Bounds;
                    matched.Add((hit.Value.Kind, hit.Value.Id, hit.Value.Name, hit.Value.DefaultPrice, tightBox));
                }
            }
            else if (line.Words.Count >= 2)
            {
                // Also test sub-spans of 1..3 words in case a merged line had "4 Purchase  Offering"
                for (int start = 0; start < line.Words.Count; start++)
                {
                    for (int len = Math.Min(3, line.Words.Count - start); len >= 1; len--)
                    {
                        var spanWords = line.Words.Skip(start).Take(len).ToList();
                        string subNorm = Normalize(string.Join("", spanWords.Select(w => w.Text)));
                        if (subNorm.Length < 4) continue;
                        var subHit = MatchCatalogItem(subNorm);
                        if (subHit != null)
                        {
                            string key = $"{subHit.Value.Kind}_{subHit.Value.Id}";
                            if (seen.Add(key))
                            {
                                Rect b = UnionBounds(spanWords);
                                matched.Add((subHit.Value.Kind, subHit.Value.Id, subHit.Value.Name, subHit.Value.DefaultPrice, b));
                            }
                            break;
                        }
                    }
                }
            }
        }

        if (!hasShopKeyword && matched.Count < 2)
            return (false, offers);

        // Find prices printed near each item (e.g. "4 Purchase", "3", "5 IPurchase") in the same shop quadrant
        // Skip items whose button now says "Purchased" / "Sold" so the overlay detects purchases automatically!
        foreach (var item in matched)
        {
            int price = item.DefaultPrice;
            double ix = item.LineBox.X;
            double iy = item.LineBox.Y;

            // Search in the SAME horizontal half (left vs right column of the 2x2 shop grid)
            bool isRightCol = ix > rw * 0.48;
            var nearbyBelow = lines
                .Where(l =>
                    l.Bounds.Y > iy + 15 &&
                    l.Bounds.Y < iy + rh * 0.44 &&
                    ((l.Bounds.X + l.Bounds.Width * 0.5) > rw * 0.48) == isRightCol)
                .OrderBy(l => l.Bounds.Y)
                .ToList();

            if (nearbyBelow.Any(l => Normalize(l.Text).Contains("purchased") || Normalize(l.Text).Contains("soldout")))
                continue;

            var priceLine = nearbyBelow
                .FirstOrDefault(l => Regex.IsMatch(l.Text, @"\b([1-9]|1[0-9]|20)\b") &&
                                     (Normalize(l.Text).Contains("purchase") || Regex.IsMatch(l.Text.Trim(), @"^\d{1,2}$")));

            if (priceLine != null)
            {
                // Extract the digit closest to "Purchase" so numbers in descriptions ("1 card", "25%") never hijack price!
                var m = Regex.Match(priceLine.Text, @"\b([1-9]|1[0-9]|20)\s*[|I]?\s*Purchase", RegexOptions.IgnoreCase);
                if (!m.Success && Regex.IsMatch(priceLine.Text.Trim(), @"^\d{1,2}$"))
                    m = Regex.Match(priceLine.Text.Trim(), @"^(\d{1,2})$");
                if (m.Success && int.TryParse(m.Groups[1].Value, out int parsed))
                    price = parsed;
            }

            // Build a clean highlight box covering that shop card slot (snapped cleanly to its left/right column!)
            double cardW = Math.Max(140, rw * 0.44);
            double cardH = Math.Max(90, rh * 0.37);
            double cardX = Math.Clamp(ix - rw * 0.145, isRightCol ? rw * 0.48 : 0, Math.Max(0, rw - cardW));
            double cardY = Math.Clamp(iy - rh * 0.035, 0, Math.Max(0, rh - cardH));

            offers.Add(new SGShopOffer
            {
                Kind = item.Kind,
                ItemId = item.Id,
                Price = price,
                ScreenBox = new Rect(offsetX + cardX, offsetY + cardY, Math.Min(cardW, rw - cardX), Math.Min(cardH, rh - cardY)),
            });
        }

        return (hasShopKeyword || offers.Count > 0, offers);
    }

    /// <summary>
    /// Reads the live Reroll button cost ("4 Reroll", "5 Reroll", etc.) at the bottom of Table Service.
    /// </summary>
    public (int? Cost, Rect? ButtonBox) ScanRerollButton(Win32Native.RECT winRect)
    {
        if (!IsAvailable || winRect.Width < 400 || winRect.Height < 300) return (null, null);
        int W = winRect.Width, H = winRect.Height;
        int rx = (int)(W * 0.28), ry = (int)(H * 0.84), rw = (int)(W * 0.23), rh = (int)(H * 0.11);
        byte[]? bgra = Win32Native.CaptureScreenBgra(winRect.Left + rx, winRect.Top + ry, rw, rh);
        if (bgra == null) return (null, null);

        var lines = RecognizeBgra(bgra, rw, rh);
        var rerollLine = lines.FirstOrDefault(l => Normalize(l.Text).Contains("reroll"));
        if (rerollLine == null) return (null, null);

        int cost = 4;
        foreach (var l in lines)
        {
            var m = Regex.Match(l.Text, @"\b([1-9]|1[0-9]|2[0-9])\b");
            if (m.Success && int.TryParse(m.Groups[1].Value, out int parsed) && parsed >= 1 && parsed <= 25)
            {
                cost = parsed;
                break;
            }
        }
        return (cost, new Rect(rx + rw * 0.08, ry + rh * 0.18, rw * 0.84, rh * 0.62));
    }

    /// <summary>
    /// Reads live Target Score ("Opponent: 1500"), Current Score ("You: 837"), Insider Info, Plays/Discards,
    /// Informants count, Wax Seals count, and Clicked Informant Tooltip IN PARALLEL (~20-30ms total!).
    /// </summary>
    public LiveHudStats ScanLiveHudStats(Win32Native.RECT winRect)
    {
        var stats = new LiveHudStats();
        if (!IsAvailable || winRect.Width < 400 || winRect.Height < 300) return stats;

        int W = winRect.Width, H = winRect.Height;

        // Capture all HUD crops up front (GDI BitBlt is ~0.5ms each), then OCR in parallel with thread-local OcrEngine!
        int trX = (int)(W * 0.74), trY = 0, trW = (int)(W * 0.255), trH = (int)(H * 0.16);
        int tlX = (int)(W * 0.05), tlY = 0, tlW = (int)(W * 0.20), tlH = (int)(H * 0.09);
        int midX = (int)(W * 0.27), midY = (int)(H * 0.59), midW = (int)(W * 0.48), midH = (int)(H * 0.09);
        int infX = 0, infY = (int)(H * 0.07), infW = (int)(W * 0.22), infH = (int)(H * 0.14);
        int tipX = (int)(W * 0.06), tipY = (int)(H * 0.06), tipW = (int)(W * 0.34), tipH = (int)(H * 0.68);
        int wsX = (int)(W * 0.73), wsY = (int)(H * 0.24), wsW = (int)(W * 0.23), wsH = (int)(H * 0.16);
        int hcX = (int)(W * 0.38), hcY = (int)(H * 0.06), hcW = (int)(W * 0.25), hcH = (int)(H * 0.08);

        byte[]? trBgra = Win32Native.CaptureScreenBgra(winRect.Left + trX, winRect.Top + trY, trW, trH);
        byte[]? tlBgra = Win32Native.CaptureScreenBgra(winRect.Left + tlX, winRect.Top + tlY, tlW, tlH);
        byte[]? midBgra = Win32Native.CaptureScreenBgra(winRect.Left + midX, winRect.Top + midY, midW, midH);
        byte[]? infBgra = Win32Native.CaptureScreenBgra(winRect.Left + infX, winRect.Top + infY, infW, infH);
        byte[]? tipBgra = Win32Native.CaptureScreenBgra(winRect.Left + tipX, winRect.Top + tipY, tipW, tipH);
        byte[]? wsBgra = Win32Native.CaptureScreenBgra(winRect.Left + wsX, winRect.Top + wsY, wsW, wsH);
        byte[]? hcBgra = Win32Native.CaptureScreenBgra(winRect.Left + hcX, winRect.Top + hcY, hcW, hcH);

        Parallel.Invoke(
            () =>
            {
                if (trBgra == null) return;
                foreach (var line in RecognizeBgra(trBgra, trW, trH, upscale2x: true))
                {
                    // Tolerates de-DE OCR quirks like "Oppohent: 7000" and "Yöu: O"
                    var opp = Regex.Match(line.Text, @"(?:Oppo[nh]ent|ppone\w*)\D*(\d[\d,]*)", RegexOptions.IgnoreCase);
                    if (opp.Success && int.TryParse(opp.Groups[1].Value.Replace(",", ""), out int g) && g >= 100)
                        stats.TargetScore = g;

                    var you = Regex.Match(line.Text, @"Y[oö0]u\s*[:;]?\s*([0oO]|\d[\d,]*)", RegexOptions.IgnoreCase);
                    if (you.Success)
                    {
                        string raw = you.Groups[1].Value.Replace(",", "");
                        if (raw.Equals("O", StringComparison.OrdinalIgnoreCase)) stats.CurrentScore = 0;
                        else if (int.TryParse(raw, out int cur) && cur >= 0) stats.CurrentScore = cur;
                    }
                }
            },
            () =>
            {
                if (tlBgra == null) return;
                // Prefer the rightmost clean integer in the top-left bar (ignores "2.0x" speed icon on far left!)
                var lines = RecognizeBgra(tlBgra, tlW, tlH, upscale2x: true)
                    .OrderByDescending(l => l.Bounds.X);
                foreach (var line in lines)
                {
                    if (line.Text.Contains('x', StringComparison.OrdinalIgnoreCase) || line.Text.Contains('.')) continue;
                    var m = Regex.Match(line.Text, @"\b(\d{1,4})\b");
                    if (m.Success && int.TryParse(m.Groups[1].Value, out int money) && money >= 0 && money <= 9999)
                    {
                        stats.Money = money;
                        break;
                    }
                }
            },
            () =>
            {
                if (midBgra == null) return;
                foreach (var line in RecognizeBgra(midBgra, midW, midH))
                {
                    var disc = Regex.Match(line.Text, @"Discard\D*(\d+)", RegexOptions.IgnoreCase);
                    if (disc.Success && int.TryParse(disc.Groups[1].Value, out int d) && d >= 0 && d <= 12)
                        stats.DiscardsRemaining = d;

                    var play = Regex.Match(line.Text, @"Play\D*(\d+)", RegexOptions.IgnoreCase);
                    if (play.Success && int.TryParse(play.Groups[1].Value, out int p) && p >= 0 && p <= 12)
                        stats.HandsRemaining = p;
                }
            },
            () =>
            {
                if (infBgra == null) return;
                foreach (var line in RecognizeBgra(infBgra, infW, infH))
                {
                    var m = Regex.Match(line.Text, @"(\d+)\s*/\s*(\d+)");
                    if (m.Success && int.TryParse(m.Groups[1].Value, out int cnt) && cnt >= 0 && cnt <= 10)
                    {
                        stats.InformantCount = cnt;
                        break;
                    }
                }
            },
            () =>
            {
                if (tipBgra == null) return;
                var tipLines = RecognizeBgra(tipBgra, tipW, tipH);
                // Confirm it's an Informant tooltip by checking for "Sell" OR typical card description words (OCR sometimes skips "Sell" on the dark-red pill!)
                bool looksLikeTooltip = tipLines.Any(l =>
                {
                    string n = Normalize(l.Text);
                    return n.Contains("sell") || n.Contains("gain") || n.Contains("integrity") ||
                           n.Contains("chips") || n.Contains("cards") || n.Contains("round") ||
                           n.Contains("discard") || n.Contains("trigger") || n.Contains("insider");
                });
                if (!looksLikeTooltip) return;

                (string Kind, int Id, string Name, int DefaultPrice)? matchedJoker = null;
                int edition = 0;
                foreach (var l in tipLines)
                {
                    string n = Normalize(l.Text);
                    if (matchedJoker == null && n.Length >= 3)
                    {
                        var hit = MatchCatalogItem(n);
                        if (hit != null && hit.Value.Kind == "joker")
                            matchedJoker = hit;
                    }
                    if (n.Contains("fear50") || (n.Contains("fear") && n.Contains("50"))) edition = 1;
                    else if (n.Contains("cunning") && n.Contains("10")) edition = 2;
                    else if (n.Contains("delight") && n.Contains("15")) edition = 3;
                    else if (n.Contains("negative")) edition = 4;
                }
                if (matchedJoker != null)
                {
                    stats.InspectedJoker = new InspectedInformant
                    {
                        JokerId = matchedJoker.Value.Id,
                        Name = matchedJoker.Value.Name,
                        Edition = edition,
                    };
                }
            },
            () =>
            {
                if (wsBgra == null) return;
                foreach (var line in RecognizeBgra(wsBgra, wsW, wsH))
                {
                    var m = Regex.Match(line.Text, @"(\d+)\s*/\s*(\d+)");
                    if (m.Success && int.TryParse(m.Groups[1].Value, out int wcnt) && wcnt >= 0 && wcnt <= 5)
                    {
                        stats.WaxSealCount = wcnt;
                        break;
                    }
                }
            },
            () =>
            {
                if (hcBgra == null) return;
                foreach (var line in RecognizeBgra(hcBgra, hcW, hcH))
                {
                    var m = Regex.Match(line.Text, @"^(.+?)\s+Level\s*(\d+)", RegexOptions.IgnoreCase);
                    if (m.Success && int.TryParse(m.Groups[2].Value, out int lv) && lv >= 1 && lv <= 99)
                    {
                        string hNorm = Normalize(m.Groups[1].Value);
                        var hand = _dataset.Hands.FirstOrDefault(h =>
                            Normalize(h.Name) == hNorm || hNorm.Contains(Normalize(h.Name)));
                        if (hand != null)
                        {
                            stats.SyncedHandLevels ??= new Dictionary<int, int>();
                            stats.SyncedHandLevels[hand.Type] = lv;
                        }
                    }
                }
            }
        );

        return stats;
    }

    /// <summary>
    /// Detects the in-game "Hand" overview modal (Level | Hand | Chips X Integrity | Plays) and syncs ALL 9 hand levels!
    /// </summary>
    public Dictionary<int, int>? ScanHandLevelsModal(Win32Native.RECT winRect)
    {
        if (!IsAvailable || winRect.Width < 500 || winRect.Height < 350) return null;
        int W = winRect.Width, H = winRect.Height;
        int mx = (int)(W * 0.05), my = (int)(H * 0.05), mw = (int)(W * 0.85), mh = (int)(H * 0.85);
        byte[]? bgra = Win32Native.CaptureScreenBgra(winRect.Left + mx, winRect.Top + my, mw, mh);
        if (bgra == null) return null;

        var lines = RecognizeBgra(bgra, mw, mh);
        bool hasHeader = lines.Any(l => Normalize(l.Text).Contains("chipsxintegrity") ||
                                        (Normalize(l.Text).Contains("chips") && Normalize(l.Text).Contains("integrity")));
        if (!hasHeader) return null;

        var synced = new Dictionary<int, int>();
        // Match longest hand names first ("Straight Flush" before "Straight") and track used lines so no two hands share a row!
        var usedLines = new HashSet<OcrLineBox>();
        foreach (var hand in _dataset.Hands.OrderByDescending(h => h.Name.Length))
        {
            string hNorm = Normalize(hand.Name);
            // Require EXACT normalized match first so "Straight" NEVER matches "Straight Flush"!
            var nameLine = lines.FirstOrDefault(l => !usedLines.Contains(l) && Normalize(l.Text) == hNorm)
                        ?? lines.FirstOrDefault(l => !usedLines.Contains(l) && Levenshtein(Normalize(l.Text), hNorm) <= 1);
            if (nameLine == null) continue;
            usedLines.Add(nameLine);

            double rowY = nameLine.Bounds.Y + nameLine.Bounds.Height * 0.5;
            double rowTol = Math.Max(16, mh * 0.032);

            var sameRowNums = lines
                .Where(l => Math.Abs((l.Bounds.Y + l.Bounds.Height * 0.5) - rowY) <= rowTol &&
                            !ReferenceEquals(l, nameLine))
                .OrderBy(l => l.Bounds.X)
                .ToList();

            // Extract the blue Chips column value directly to the right of the hand name (always 2-3 digits so OCR reads it reliably!)
            var chipsLine = sameRowNums
                .FirstOrDefault(l => l.Bounds.X > nameLine.Bounds.X + 20 && l.Bounds.X < nameLine.Bounds.X + mw * 0.36);

            int? inferredLv = null;

            if (chipsLine != null && hand.GrowthChips > 0)
            {
                var m = Regex.Match(chipsLine.Text, @"\b(\d{1,5})\b");
                if (m.Success && int.TryParse(m.Groups[1].Value, out int chips) &&
                    chips >= hand.BaseChips && (chips - hand.BaseChips) % hand.GrowthChips == 0)
                {
                    int lv = 1 + (chips - hand.BaseChips) / hand.GrowthChips;
                    if (lv >= 1 && lv <= 99)
                    {
                        // Optional cross-check if OCR also read a 2-digit Mult right beside Chips
                        var multLine = sameRowNums.FirstOrDefault(l => l.Bounds.X > chipsLine.Bounds.X + 40 && l.Bounds.X < chipsLine.Bounds.X + mw * 0.28);
                        if (multLine != null && Regex.Match(multLine.Text, @"\b(\d{1,4})\b") is { Success: true } mm &&
                            int.TryParse(mm.Groups[1].Value, out int mult))
                        {
                            int expectedMult = hand.BaseMult + (lv - 1) * hand.GrowthMult;
                            if (mult == expectedMult) inferredLv = lv;
                        }
                        else
                        {
                            inferredLv = lv;
                        }
                    }
                }
            }

            // Fallback: read the Level badge directly to the left of the hand name
            if (!inferredLv.HasValue)
            {
                var leftNum = sameRowNums.FirstOrDefault(l => l.Bounds.X < nameLine.Bounds.X);
                if (leftNum != null)
                {
                    var m = Regex.Match(leftNum.Text, @"\b(\d{1,2})\b");
                    if (m.Success && int.TryParse(m.Groups[1].Value, out int lv) && lv >= 1 && lv <= 99)
                        inferredLv = lv;
                }
            }

            if (inferredLv.HasValue)
                synced[hand.Type] = inferredLv.Value;
        }

        return synced.Count >= 4 ? synced : null;
    }

    private static readonly HashSet<string> IgnoredUiWords = new(StringComparer.Ordinal)
    {
        "common", "uncommon", "rare", "legendary", "epic", "sell", "purchase", "purchased",
        "reroll", "nextround", "tableservice", "informants", "waxseals", "chips", "integrity"
    };

    private (string Kind, int Id, string Name, int DefaultPrice)? MatchCatalogItem(string normLine)
    {
        if (IgnoredUiWords.Contains(normLine)) return null;

        // Pass 1: exact match, or full item name contained in line, or line covers >=75% of item name
        foreach (var item in _catalog)
        {
            if (normLine == item.NormName ||
                (item.NormName.Length >= 5 && normLine.Contains(item.NormName)) ||
                (normLine.Length >= 7 && normLine.Length >= item.NormName.Length * 0.75 && item.NormName.Contains(normLine)))
                return (item.Kind, item.Id, item.Name, item.DefaultPrice);
        }

        // Pass 2: small Levenshtein tolerance (1-2 OCR char typos on longer titles)
        (string Kind, int Id, string Name, int DefaultPrice)? best = null;
        int bestDist = int.MaxValue;
        foreach (var item in _catalog)
        {
            if (Math.Abs(normLine.Length - item.NormName.Length) > 2) continue;
            int maxAllowed = item.NormName.Length >= 8 ? 2 : 1;
            int d = Levenshtein(normLine, item.NormName);
            if (d <= maxAllowed && d < bestDist)
            {
                bestDist = d;
                best = (item.Kind, item.Id, item.Name, item.DefaultPrice);
            }
        }
        return best;
    }

    private static Rect? FindMatchedWordsBounds(OcrLineBox line, string itemName)
    {
        if (line.Words.Count == 0) return null;
        var targetWords = itemName.Split(' ', StringSplitOptions.RemoveEmptyEntries).Select(Normalize).Where(w => w.Length >= 2).ToList();
        var hitWords = line.Words.Where(w =>
        {
            string nw = Normalize(w.Text);
            return nw.Length >= 2 && targetWords.Any(tw => tw == nw || (nw.Length >= 4 && (tw.Contains(nw) || nw.Contains(tw))));
        }).ToList();
        return hitWords.Count > 0 ? UnionBounds(hitWords) : null;
    }

    private static Rect UnionBounds(List<OcrWordBox> words)
    {
        double minX = words.Min(w => w.Bounds.X);
        double minY = words.Min(w => w.Bounds.Y);
        double maxX = words.Max(w => w.Bounds.Right);
        double maxY = words.Max(w => w.Bounds.Bottom);
        return new Rect(minX, minY, Math.Max(1, maxX - minX), Math.Max(1, maxY - minY));
    }

    private static string Normalize(string s)
    {
        var chars = s.Where(char.IsLetterOrDigit).Select(char.ToLowerInvariant).ToArray();
        return new string(chars);
    }

    private static int Levenshtein(string a, string b)
    {
        int n = a.Length, m = b.Length;
        int[] prev = new int[m + 1];
        int[] curr = new int[m + 1];
        for (int j = 0; j <= m; j++) prev[j] = j;
        for (int i = 1; i <= n; i++)
        {
            curr[0] = i;
            for (int j = 1; j <= m; j++)
            {
                int cost = a[i - 1] == b[j - 1] ? 0 : 1;
                curr[j] = Math.Min(Math.Min(curr[j - 1] + 1, prev[j] + 1), prev[j - 1] + cost);
            }
            (prev, curr) = (curr, prev);
        }
        return prev[m];
    }
}
