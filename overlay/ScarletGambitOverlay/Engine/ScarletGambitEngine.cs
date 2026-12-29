using ScarletGambitOverlay.Models;

namespace ScarletGambitOverlay.Engine;

public sealed class ScarletGambitEngine
{
    public const int HT_STRAIGHT_FLUSH = 4;
    public const int HT_FOUR_OF_A_KIND = 5;
    public const int HT_FULL_HOUSE = 6;
    public const int HT_FLUSH = 7;
    public const int HT_STRAIGHT = 8;
    public const int HT_THREE_OF_A_KIND = 9;
    public const int HT_TWO_PAIR = 10;
    public const int HT_ONE_PAIR = 11;
    public const int HT_HIGH_CARD = 12;

    private readonly SGDataset _data;
    private readonly Dictionary<int, SGHandDef> _handByType;
    private readonly Dictionary<int, SGJokerDef> _jokerById;
    private readonly Dictionary<int, SGPlanetDef> _planetById;
    private readonly Dictionary<int, SGTarotDef> _tarotById;

    private static readonly HashSet<int> OddRanks = new() { 1, 3, 5, 7, 9 };
    private static readonly HashSet<int> EvenRanks = new() { 2, 4, 6, 8, 10 };

    public ScarletGambitEngine(SGDataset data)
    {
        _data = data;
        _handByType = data.Hands.ToDictionary(h => h.Type);
        _jokerById = data.Jokers.ToDictionary(j => j.Id);
        _planetById = data.Planets.ToDictionary(p => p.Id);
        _tarotById = data.Tarots.ToDictionary(t => t.Id);
    }

    public SGJokerDef? GetJoker(int id) => _jokerById.TryGetValue(id, out var j) ? j : null;
    public SGPlanetDef? GetPlanet(int id) => _planetById.TryGetValue(id, out var p) ? p : null;
    public SGTarotDef? GetTarot(int id) => _tarotById.TryGetValue(id, out var t) ? t : null;

    public Dictionary<int, int> DefaultHandLevels() =>
        _data.Hands.ToDictionary(h => h.Type, _ => 1);

    public int GetMaxJokerSlots(SGRunState state)
    {
        int slots = _data.Constants.MaxJokerSlots;
        if (state.CharacterId == 2) slots += 1;
        slots += state.Jokers.Count(j => j.Edition == 4);
        return slots;
    }

    public static int BaseChips(int rank) => rank == 1 ? 11 : (rank >= 2 && rank <= 10 ? rank : 10);

    private static int EffectiveSuitGroup(int suit, bool hasAlliance) =>
        !hasAlliance ? suit : (suit == 1 || suit == 2 ? 1 : 3);

    private static bool IsFace(SGCard c, bool hasEnsemble) =>
        c.Enhancement != 8 && (hasEnsemble || (c.Rank >= 11 && c.Rank <= 13));

    private static bool MatchesSuit(SGCard c, int targetSuit, bool hasAlliance) =>
        c.Enhancement != 8 &&
        (c.Enhancement == 3 || EffectiveSuitGroup(c.Suit, hasAlliance) == EffectiveSuitGroup(targetSuit, hasAlliance));

    private static List<SGCard>? FindFlush(List<SGCard> nonStone, int minLen, bool hasAlliance)
    {
        if (nonStone.Count < minLen) return null;
        int[] groups = hasAlliance ? new[] { 1, 3 } : new[] { 1, 2, 3, 4 };
        List<SGCard>? best = null;
        foreach (int g in groups)
        {
            var matched = nonStone
                .Where(c => c.Enhancement == 3 || EffectiveSuitGroup(c.Suit, hasAlliance) == g)
                .ToList();
            if (matched.Count >= minLen && (best == null || matched.Count > best.Count))
                best = matched;
        }
        return best;
    }

    private static List<SGCard>? FindStraight(List<SGCard> nonStone, int minLen, bool allowGap)
    {
        if (nonStone.Count < minLen) return null;
        var byRank = new Dictionary<int, SGCard>();
        foreach (var c in nonStone)
        {
            if (!byRank.TryGetValue(c.Rank, out var prev) || c.Enhancement > prev.Enhancement || c.Edition > prev.Edition)
                byRank[c.Rank] = c;
        }
        var entries = new List<(int Val, SGCard Card)>();
        foreach (var kv in byRank)
        {
            entries.Add((kv.Key, kv.Value));
            if (kv.Key == 1) entries.Add((14, kv.Value));
        }
        entries.Sort((a, b) => b.Val.CompareTo(a.Val));

        int maxStep = allowGap ? 2 : 1;
        for (int s = 0; s < entries.Count; s++)
        {
            var chain = new List<SGCard> { entries[s].Card };
            var used = new HashSet<string> { entries[s].Card.Uid };
            int prevVal = entries[s].Val;
            for (int j = s + 1; j < entries.Count && chain.Count < 5; j++)
            {
                if (used.Contains(entries[j].Card.Uid)) continue;
                int diff = prevVal - entries[j].Val;
                if (diff >= 1 && diff <= maxStep)
                {
                    chain.Add(entries[j].Card);
                    used.Add(entries[j].Card.Uid);
                    prevVal = entries[j].Val;
                }
            }
            if (chain.Count >= minLen)
            {
                var ranks = chain.Select(x => x.Rank).ToHashSet();
                return nonStone.Where(c => ranks.Contains(c.Rank)).ToList();
            }
        }
        return null;
    }

    public (int HandType, List<int> AllTypes, List<SGCard> ScoringCards) RecognizeHand(
        List<SGCard> played, List<SGEquippedJoker> jokers)
    {
        var jIds = jokers.Select(j => j.JokerId).ToHashSet();
        bool hasSplash = jIds.Contains(15);
        bool hasFourFinger = jIds.Contains(18);
        bool hasAlliance = jIds.Contains(20);
        bool hasShortcut = jIds.Contains(29);
        int minSF = hasFourFinger ? 4 : 5;

        var nonStone = played.Where(c => c.Enhancement != 8).ToList();
        var stone = played.Where(c => c.Enhancement == 8).ToList();

        var groups = nonStone.GroupBy(c => c.Rank)
            .Select(g => g.ToList())
            .OrderByDescending(g => g.Count)
            .ThenByDescending(g => BaseChips(g[0].Rank))
            .ThenByDescending(g => g[0].Rank)
            .ToList();

        var flushCards = FindFlush(nonStone, minSF, hasAlliance);
        var straightCards = FindStraight(nonStone, minSF, hasShortcut);
        bool hasFlush = flushCards != null;
        bool hasStraight = straightCards != null;
        bool hasFour = groups.Count > 0 && groups[0].Count >= 4;
        bool hasThree = groups.Count > 0 && groups[0].Count >= 3;
        var pairs = groups.Where(g => g.Count >= 2).ToList();
        bool hasFullHouse = groups.Count >= 2 && groups[0].Count >= 3 && groups[1].Count >= 2;
        bool hasTwoPair = pairs.Count >= 2;
        bool hasPair = pairs.Count >= 1;

        bool hasSF = false;
        List<SGCard> sfScoring = new();
        if (hasFlush && hasStraight && flushCards != null && straightCards != null)
        {
            var sub = FindStraight(flushCards, minSF, hasShortcut);
            if (sub != null)
            {
                hasSF = true;
                sfScoring = sub;
            }
            else if (hasFourFinger)
            {
                hasSF = true;
                var uids = flushCards.Select(c => c.Uid).Concat(straightCards.Select(c => c.Uid)).ToHashSet();
                sfScoring = nonStone.Where(c => uids.Contains(c.Uid)).ToList();
            }
        }

        var allTypes = new List<int>();
        if (hasSF) allTypes.Add(HT_STRAIGHT_FLUSH);
        if (hasFour) allTypes.Add(HT_FOUR_OF_A_KIND);
        if (hasFullHouse) allTypes.Add(HT_FULL_HOUSE);
        if (hasFlush) allTypes.Add(HT_FLUSH);
        if (hasStraight) allTypes.Add(HT_STRAIGHT);
        if (hasThree) allTypes.Add(HT_THREE_OF_A_KIND);
        if (hasTwoPair) allTypes.Add(HT_TWO_PAIR);
        if (hasPair) allTypes.Add(HT_ONE_PAIR);
        allTypes.Add(HT_HIGH_CARD);

        int primary = allTypes[0];
        List<SGCard> baseScoring = primary switch
        {
            HT_STRAIGHT_FLUSH => sfScoring,
            HT_FOUR_OF_A_KIND => groups[0].Take(4).ToList(),
            HT_FULL_HOUSE => groups[0].Take(3).Concat(groups[1].Take(2)).ToList(),
            HT_FLUSH => flushCards!,
            HT_STRAIGHT => straightCards!,
            HT_THREE_OF_A_KIND => groups[0].Take(3).ToList(),
            HT_TWO_PAIR => pairs[0].Take(2).Concat(pairs[1].Take(2)).ToList(),
            HT_ONE_PAIR => pairs[0].Take(2).ToList(),
            _ => groups.Count > 0 ? new List<SGCard> { groups[0][0] } : new List<SGCard>()
        };

        var scoringUids = baseScoring.Select(c => c.Uid).ToHashSet();
        foreach (var sc in stone) scoringUids.Add(sc.Uid);
        if (hasSplash) foreach (var c in played) scoringUids.Add(c.Uid);

        var finalScoring = played.Where(c => scoringUids.Contains(c.Uid)).ToList();
        return (primary, allTypes, finalScoring);
    }

    public SGPlayEvaluation EvaluatePlay(SGRunState state, List<SGCard> played)
    {
        var playedUids = played.Select(c => c.Uid).ToHashSet();
        var held = state.Hand.Where(c => !playedUids.Contains(c.Uid)).ToList();
        if (played.Count == 0)
            return new SGPlayEvaluation { PlayedCards = played, HeldCards = held, HandName = "None" };

        var (handType, allTypes, scoringCards) = RecognizeHand(played, state.Jokers);
        var hDef = _handByType.TryGetValue(handType, out var hd) ? hd : _data.Hands.Last();
        int lv = Math.Max(1, state.HandLevels.TryGetValue(handType, out var lvl) ? lvl : 1);

        double chips = hDef.BaseChips + hDef.GrowthChips * (lv - 1);
        double mult = hDef.BaseMult + hDef.GrowthMult * (lv - 1);

        bool hasAlliance = state.Jokers.Any(j => j.JokerId == 20);
        bool hasEnsemble = state.Jokers.Any(j => j.JokerId == 31);
        bool HasHT(int t) => allTypes.Contains(t);

        var working = scoringCards.Select(c => c.Clone()).ToList();
        var vampireExtra = new Dictionary<string, int>();
        foreach (var eq in state.Jokers)
        {
            if (eq.JokerId == 47)
            {
                int abs = 0;
                foreach (var c in working)
                {
                    if (c.Enhancement > 0) { c.Enhancement = 0; abs++; }
                }
                vampireExtra[eq.Uid] = abs;
            }
        }

        // Phase C: PerCard
        foreach (var c in working)
        {
            bool isStone = c.Enhancement == 8;
            int retriggers = 0;
            if (!isStone)
            {
                foreach (var eq in state.Jokers)
                {
                    if (eq.JokerId == 26 && OddRanks.Contains(c.Rank)) retriggers++;
                    else if (eq.JokerId == 27 && EvenRanks.Contains(c.Rank)) retriggers++;
                    else if (eq.JokerId == 34 && IsFace(c, hasEnsemble)) retriggers++;
                }
            }
            for (int t = 0; t <= retriggers; t++)
            {
                chips += isStone ? 50 : BaseChips(c.Rank);
                if (c.Enhancement == 2) chips += 30;
                if (c.Enhancement == 1) mult += 4;
                else if (c.Enhancement == 4) mult *= 2.0;
                else if (c.Enhancement == 7 && state.UseExpectedLucky) mult += 4.0;

                if (c.Edition == 1) chips += 50;
                else if (c.Edition == 2) mult += 10;
                else if (c.Edition == 3) mult *= 1.5;

                if (!isStone)
                {
                    foreach (var eq in state.Jokers)
                    {
                        switch (eq.JokerId)
                        {
                            case 1: if (MatchesSuit(c, 3, hasAlliance)) mult += 3; break;
                            case 2: if (MatchesSuit(c, 2, hasAlliance)) mult += 3; break;
                            case 3: if (MatchesSuit(c, 1, hasAlliance)) mult += 3; break;
                            case 4: if (MatchesSuit(c, 4, hasAlliance)) mult += 3; break;
                            case 32: if (IsFace(c, hasEnsemble)) chips += 30; break;
                            case 33: if (IsFace(c, hasEnsemble)) mult += 6; break;
                            case 35: if (c.Rank == 12 || c.Rank == 13) mult *= 2.0; break;
                            case 45: if (EvenRanks.Contains(c.Rank)) mult += 4; break;
                            case 46: if (OddRanks.Contains(c.Rank)) chips += 31; break;
                        }
                    }
                }
            }
        }

        // Phase D: Held Lurk (Steel) cards
        foreach (var hc in held)
        {
            if (hc.Enhancement == 5) mult *= 1.5;
        }

        // Phase E: PerJoker left-to-right
        int unscored = Math.Max(0, played.Count - working.Count);
        int allLevelSum = _data.Hands.Sum(h => Math.Max(1, state.HandLevels.TryGetValue(h.Type, out var x) ? x : 1));

        foreach (var eq in state.Jokers)
        {
            int st = Math.Max(0, eq.Stacks);
            switch (eq.JokerId)
            {
                case 5: if (HasHT(HT_ONE_PAIR)) mult += 8; break;
                case 6: if (HasHT(HT_THREE_OF_A_KIND)) mult += 12; break;
                case 7: if (HasHT(HT_TWO_PAIR)) mult += 10; break;
                case 8: if (HasHT(HT_STRAIGHT)) mult += 12; break;
                case 9: if (HasHT(HT_FLUSH)) mult += 10; break;
                case 10: if (HasHT(HT_ONE_PAIR)) chips += 50; break;
                case 11: if (HasHT(HT_THREE_OF_A_KIND)) chips += 80; break;
                case 12: if (HasHT(HT_TWO_PAIR)) chips += 60; break;
                case 13: if (HasHT(HT_STRAIGHT)) chips += 60; break;
                case 14: if (HasHT(HT_FLUSH)) chips += 60; break;
                case 16: mult *= 1.0 + st * 0.2; break;
                case 19: if (HasHT(HT_FLUSH)) mult *= 2.0; break;
                case 22: chips += st * 5; break;
                case 23: mult *= 1.0 + st * 0.3; break;
                case 24: chips += Math.Max(0, state.DiscardsRemaining) * 25; break;
                case 28: chips += (st + (HasHT(HT_STRAIGHT) ? 1 : 0)) * 15; break;
                case 30: if (HasHT(HT_STRAIGHT)) mult *= 3.0; break;
                case 36: if (state.DiscardsRemaining >= 2) mult += 15; break;
                case 37: chips += st * 25; break;
                case 38: mult *= 1.0 + st * 0.25; break;
                case 40: mult += state.Jokers.Count * 3; break;
                case 42: if (state.HandsRemaining == 1) mult *= 3.0; break;
                case 44: mult *= 1.0 + st * 0.15; break;
                case 47: mult *= 1.0 + (st + (vampireExtra.TryGetValue(eq.Uid, out var vx) ? vx : 0)) * 0.1; break;
                case 51: mult += allLevelSum * 2; break;
                case 54: mult += (st + (HasHT(HT_ONE_PAIR) ? 1 : 0)) * 2; break;
                case 55: mult *= 1.0 + st * 0.1; break;
                case 56: mult += 5 + (st + unscored) * 4; break;
                case 58: chips += 20 + st * 20; mult *= 1.0 + st * 0.1; break;
                case 59: chips += lv * 15; break;
                case 60:
                    var ns = working.Where(c => c.Enhancement != 8).ToList();
                    if (ns.Count >= 2 && ns.Select(c => c.Rank).Distinct().Count() == ns.Count) chips += 60;
                    break;
                case 61:
                    bool has3s = FindFlush(played.Where(c => c.Enhancement != 8).ToList(), 3, hasAlliance) != null;
                    chips += 50 + (st + (HasHT(HT_STRAIGHT) && has3s ? 1 : 0)) * 50;
                    break;
                case 62: mult += (st + (working.Count == 5 ? 1 : 0)) * 4; break;
                case 63: if (working.Count == 2) mult += 15; break;
                case 64: chips += unscored * 20; break;
                case 65: chips += st * 20; break;
                case 66: mult *= 1.0 + st * 0.3; break;
                case 67: mult += st * 10; break;
                case 68: mult *= 1.0 + st * 0.2; break;
                case 69: mult *= 1.0 + st * 0.3; break;
                case 71: mult += (st + (unscored == 2 ? 1 : 0)) * 10; break;
                case 72:
                    int plain = working.Count(c => c.Enhancement == 0);
                    chips += plain * 3;
                    mult += plain * 2;
                    break;
            }

            if (eq.Edition == 1) chips += 50;
            else if (eq.Edition == 2) mult += 10;
            else if (eq.Edition == 3) mult *= 1.5;
        }

        long total = (long)Math.Floor(chips * mult);
        int remNeed = Math.Max(0, state.TargetScore - state.CurrentScore);
        return new SGPlayEvaluation
        {
            PlayedCards = played,
            HeldCards = held,
            HandType = handType,
            HandName = hDef.Name,
            HandLevel = lv,
            ScoringUids = working.Select(c => c.Uid).ToHashSet(),
            FinalChips = (int)Math.Round(chips),
            FinalMult = Math.Round(mult, 2),
            TotalScore = total,
            ClearsTarget = remNeed > 0 && total >= remNeed,
        };
    }

    public List<SGPlayEvaluation> FindBestPlays(SGRunState state, int topN = 3)
    {
        int n = state.Hand.Count;
        if (n == 0) return new List<SGPlayEvaluation>();
        var all = new List<SGPlayEvaluation>();
        var chosen = new List<SGCard>(5);
        int maxPick = Math.Min(5, n);

        void Dfs(int start)
        {
            if (chosen.Count > 0) all.Add(EvaluatePlay(state, new List<SGCard>(chosen)));
            if (chosen.Count == maxPick) return;
            for (int i = start; i < n; i++)
            {
                chosen.Add(state.Hand[i]);
                Dfs(i + 1);
                chosen.RemoveAt(chosen.Count - 1);
            }
        }
        Dfs(0);

        var sorted = all
            .OrderByDescending(e => e.TotalScore)
            .ThenByDescending(e => e.HeldCards.Sum(c => c.Enhancement == 5 ? 3 : c.Enhancement == 6 ? 2 : 0))
            .ThenBy(e => e.PlayedCards.Count);

        var result = new List<SGPlayEvaluation>();
        var seen = new HashSet<string>();
        foreach (var ev in sorted)
        {
            string key = $"{ev.HandType}:{ev.TotalScore}:{string.Join(",", ev.ScoringUids.OrderBy(x => x))}";
            if (!seen.Add(key)) continue;
            result.Add(ev);
            if (result.Count >= topN) break;
        }
        return result;
    }

    public SGReorderSuggestion FindBestJokerOrder(SGRunState state, List<SGCard> played)
    {
        long cur = EvaluatePlay(state, played).TotalScore;
        if (state.Jokers.Count <= 1 || played.Count == 0)
            return new SGReorderSuggestion { Improved = false, CurrentScore = cur, BestScore = cur, BestOrderUids = state.Jokers.Select(j => j.Uid).ToList() };

        long best = cur;
        var bestOrder = state.Jokers.Select(j => j.Uid).ToList();
        if (state.Jokers.Count <= 6)
        {
            var arr = new List<SGEquippedJoker>(state.Jokers);
            var simState = new SGRunState
            {
                CharacterId = state.CharacterId,
                Hand = state.Hand,
                Jokers = arr,
                HandLevels = state.HandLevels,
                HandsRemaining = state.HandsRemaining,
                DiscardsRemaining = state.DiscardsRemaining,
                Money = state.Money,
                CurrentScore = state.CurrentScore,
                TargetScore = state.TargetScore,
                UseExpectedLucky = state.UseExpectedLucky,
            };
            void Permute(int k)
            {
                if (k == arr.Count)
                {
                    long sc = EvaluatePlay(simState, played).TotalScore;
                    if (sc > best)
                    {
                        best = sc;
                        bestOrder = arr.Select(j => j.Uid).ToList();
                    }
                    return;
                }
                for (int i = k; i < arr.Count; i++)
                {
                    (arr[k], arr[i]) = (arr[i], arr[k]);
                    Permute(k + 1);
                    (arr[k], arr[i]) = (arr[i], arr[k]);
                }
            }
            Permute(0);
        }
        return new SGReorderSuggestion { Improved = best > cur, CurrentScore = cur, BestScore = best, BestOrderUids = bestOrder };
    }

    public SGDiscardRecommendation? FindBestDiscard(SGRunState state)
    {
        if (state.DiscardsRemaining <= 0 || state.Hand.Count < 2) return null;
        long curBest = FindBestPlays(state, 1).FirstOrDefault()?.TotalScore ?? 0;

        var inHand = state.Hand.Select(c => (c.Suit, c.Rank)).ToHashSet();
        var pool = new List<SGCard>();
        for (int s = 1; s <= 4; s++)
            for (int r = 1; r <= 13; r++)
            {
                if (state.CharacterId == 3 && r >= 11) continue;
                if (inHand.Contains((s, r))) continue;
                pool.Add(new SGCard { Uid = $"p_{s}_{r}", Suit = s, Rank = r });
            }
        if (pool.Count < 5) return null;

        bool hasAlliance = state.Jokers.Any(j => j.JokerId == 20);
        var candidates = new List<(List<SGCard> Keep, string Reason)>();
        var seen = new HashSet<string>();
        void AddCand(List<SGCard> keep, string reason)
        {
            int drop = state.Hand.Count - keep.Count;
            if (drop < 1 || drop > 5) return;
            string k = string.Join("|", keep.Select(c => c.Uid).OrderBy(x => x));
            if (seen.Add(k)) candidates.Add((keep, reason));
        }

        foreach (int sg in hasAlliance ? new[] { 1, 3 } : new[] { 1, 2, 3, 4 })
        {
            var matched = state.Hand.Where(c => c.Enhancement == 3 || (c.Enhancement != 8 && EffectiveSuitGroup(c.Suit, hasAlliance) == sg)).ToList();
            if (matched.Count >= 3) AddCand(matched, $"Chase Flush ({matched.Count} suited)");
        }
        var paired = state.Hand.Where(c => c.Enhancement != 8).GroupBy(c => c.Rank).Where(g => g.Count() >= 2).SelectMany(g => g).ToList();
        if (paired.Count >= 2) AddCand(paired, "Keep pairs/trips for Full House or 4-of-a-Kind");
        var byVal = state.Hand.OrderByDescending(c => BaseChips(c.Rank) + (c.Enhancement == 5 ? 25 : c.Enhancement > 0 ? 12 : 0) + (c.Edition > 0 ? 18 : 0)).ToList();
        foreach (int dropN in new[] { 3, 4, 5 })
            if (state.Hand.Count - dropN >= 2) AddCand(byVal.Take(state.Hand.Count - dropN).ToList(), $"Cycle {dropN} lowest cards");

        uint seed = 133742;
        int RandInt(int max) { seed = unchecked(seed * 1664525u + 1013904223u); return (int)(seed % (uint)max); }

        SGDiscardRecommendation? best = null;
        foreach (var (keep, reason) in candidates)
        {
            var keepSet = keep.Select(c => c.Uid).ToHashSet();
            var dropCards = state.Hand.Where(c => !keepSet.Contains(c.Uid)).ToList();
            long sum = 0;
            const int samples = 18;
            for (int s = 0; s < samples; s++)
            {
                var simHand = new List<SGCard>(keep);
                var usedIdx = new HashSet<int>();
                while (simHand.Count < state.Hand.Count && usedIdx.Count < pool.Count)
                {
                    int idx = RandInt(pool.Count);
                    if (usedIdx.Add(idx)) simHand.Add(pool[idx]);
                }
                var simState = new SGRunState
                {
                    CharacterId = state.CharacterId,
                    Hand = simHand,
                    Jokers = state.Jokers,
                    HandLevels = state.HandLevels,
                    HandsRemaining = state.HandsRemaining,
                    DiscardsRemaining = Math.Max(0, state.DiscardsRemaining - 1),
                    Money = state.Money,
                    CurrentScore = state.CurrentScore,
                    TargetScore = state.TargetScore,
                    UseExpectedLucky = state.UseExpectedLucky,
                };
                sum += FindBestPlays(simState, 1).FirstOrDefault()?.TotalScore ?? 0;
            }
            long avg = sum / samples;
            if (best == null || avg > best.ExpectedNextScore)
            {
                best = new SGDiscardRecommendation
                {
                    DiscardCards = dropCards,
                    ExpectedNextScore = avg,
                    ExpectedGain = avg - curBest,
                    Reason = reason,
                };
            }
        }
        return best;
    }

    public List<SGShopAdvice> EvaluateShopOffers(SGRunState state, List<SGShopOffer> offers)
    {
        // Evaluate across realistic everyday hands (NOT a fake Royal Straight Flush!) weighted by playability & current build levels!
        var probeHands = new List<(int HandType, double Weight, List<SGCard> Cards)>
        {
            (HT_TWO_PAIR, 0.30, new() { new() { Suit = 2, Rank = 12 }, new() { Suit = 1, Rank = 12 }, new() { Suit = 3, Rank = 8 }, new() { Suit = 4, Rank = 8 }, new() { Suit = 2, Rank = 4 } }),
            (HT_ONE_PAIR, 0.22, new() { new() { Suit = 2, Rank = 13 }, new() { Suit = 3, Rank = 13 }, new() { Suit = 1, Rank = 10 }, new() { Suit = 4, Rank = 6 }, new() { Suit = 2, Rank = 4 } }),
            (HT_FLUSH, 0.22, new() { new() { Suit = 2, Rank = 13 }, new() { Suit = 2, Rank = 10 }, new() { Suit = 2, Rank = 8 }, new() { Suit = 2, Rank = 6 }, new() { Suit = 2, Rank = 3 } }),
            (HT_FULL_HOUSE, 0.14, new() { new() { Suit = 1, Rank = 11 }, new() { Suit = 2, Rank = 11 }, new() { Suit = 3, Rank = 11 }, new() { Suit = 2, Rank = 6 }, new() { Suit = 4, Rank = 6 } }),
            (HT_STRAIGHT, 0.12, new() { new() { Suit = 1, Rank = 10 }, new() { Suit = 2, Rank = 9 }, new() { Suit = 3, Rank = 8 }, new() { Suit = 4, Rank = 7 }, new() { Suit = 1, Rank = 6 } }),
        };

        // Boost weight of any hand type the player already upgraded to Lv.2+
        var weightedProbes = probeHands.Select(p =>
        {
            int lv = state.HandLevels.TryGetValue(p.HandType, out int l) ? l : 1;
            return (p.HandType, Weight: p.Weight * (1.0 + (lv - 1) * 0.45), p.Cards);
        }).ToList();
        double totalWeight = weightedProbes.Sum(x => x.Weight);

        double EvalWeightedAvg(SGRunState st)
        {
            double sum = 0;
            foreach (var p in weightedProbes)
            {
                var ps = new SGRunState
                {
                    CharacterId = st.CharacterId, Hand = p.Cards, Jokers = st.Jokers,
                    HandLevels = st.HandLevels, HandsRemaining = st.HandsRemaining, DiscardsRemaining = st.DiscardsRemaining,
                    Money = st.Money, CurrentScore = st.CurrentScore, TargetScore = st.TargetScore, UseExpectedLucky = st.UseExpectedLucky
                };
                sum += EvaluatePlay(ps, p.Cards).TotalScore * p.Weight;
            }
            return sum / totalWeight;
        }

        double baseAvg = Math.Max(1.0, EvalWeightedAvg(state));
        bool hasSlot = state.Jokers.Count < GetMaxJokerSlots(state);

        // Realistic rarity/playability weights for Lagers (Straight Flush is rare unless Clemency/Alliance/Leap of Faith!)
        bool hasStraightFlushBuild = state.Jokers.Any(j => j.JokerId is 18 or 20 or 29);

        var outList = new List<SGShopAdvice>();
        foreach (var offer in offers)
        {
            if (offer.Kind == "joker" && _jokerById.TryGetValue(offer.ItemId, out var jDef))
            {
                // Niche conditional scalers (Speculator=68 needs Chance cards, Devouring=47 needs Insignias, Chaos=37 needs Chaos) start conservative (1 stack, not 3!)
                int assumedStacks = jDef.Scaling == null ? 0 : (jDef.Id is 68 or 37 or 66 ? 1 : 2);
                var simJ = new SGEquippedJoker { JokerId = jDef.Id, Edition = offer.Edition, Stacks = assumedStacks };
                double bestGain = 0;
                string? swapName = null;
                if (hasSlot || offer.Edition == 4)
                {
                    bestGain = EvalWeightedAvg(CloneStateWithJokers(state, state.Jokers.Concat(new[] { simJ }).ToList())) - baseAvg;
                }
                else
                {
                    for (int i = 0; i < state.Jokers.Count; i++)
                    {
                        var swapped = new List<SGEquippedJoker>(state.Jokers) { [i] = simJ };
                        double g = EvalWeightedAvg(CloneStateWithJokers(state, swapped)) - baseAvg;
                        if (g > bestGain) { bestGain = g; swapName = GetJoker(state.Jokers[i].JokerId)?.Name; }
                    }
                }
                double pct = bestGain / baseAvg * 100.0;
                // Only award big scaling bonus to reliable xMult scalers (not ultra-niche Speculator/Spy)
                int util = jDef.Id is 68 or 37 ? 8
                         : jDef.Scaling?.Scaling is "multMul" or "both" ? 32
                         : jDef.Quality >= 4 ? 28
                         : jDef.Quality == 3 ? 18 : 6;
                int rating = (int)Math.Round(pct * 1.25 + util - offer.Price * 2.2);
                string verdict = rating >= 62 ? "MUST BUY" : rating >= 34 ? "STRONG BUY" : rating >= 14 ? "SITUATIONAL" : "SKIP";
                string reason = bestGain > 0 ? $"+{bestGain:N0} avg pts (+{pct:F0}%)" : jDef.Desc;
                if (swapName != null) reason += $" · Swap {swapName}";
                outList.Add(new SGShopAdvice { Offer = offer, Name = jDef.Name, Verdict = verdict, Score = rating, ProjectedGain = (long)bestGain, Reason = reason });
            }
            else if (offer.Kind == "planet" && _planetById.TryGetValue(offer.ItemId, out var pDef))
            {
                var nextLvs = new Dictionary<int, int>(state.HandLevels);
                int curLv = nextLvs.TryGetValue(pDef.HandType, out var cLv) ? cLv : 1;
                nextLvs[pDef.HandType] = curLv + 1;
                var s2 = new SGRunState
                {
                    CharacterId = state.CharacterId, Hand = state.Hand, Jokers = state.Jokers,
                    HandLevels = nextLvs, HandsRemaining = state.HandsRemaining, DiscardsRemaining = state.DiscardsRemaining,
                    Money = state.Money, CurrentScore = state.CurrentScore, TargetScore = state.TargetScore,
                    UseExpectedLucky = state.UseExpectedLucky
                };
                double gain = Math.Max(0, EvalWeightedAvg(s2) - baseAvg);
                double pct = gain / baseAvg * 100.0;
                // Bonus if upgrading a hand you already invested in (Lv.2+); penalize rare hands (Straight Flush / 4oaK) unless built for them
                int focusBonus = curLv >= 2 ? 22 : (pDef.HandType == HT_STRAIGHT_FLUSH && !hasStraightFlushBuild ? -28 : pDef.HandType == HT_FOUR_OF_A_KIND ? -12 : 8);
                int rating = (int)Math.Round(pct * 2.2 + focusBonus - offer.Price * 2);
                string verdict = rating >= 48 ? "MUST BUY" : rating >= 24 ? "STRONG BUY" : rating >= 8 ? "SITUATIONAL" : "SKIP";
                string reason = gain > 0
                    ? $"+{gain:N0} avg pts (Lv.{curLv}→{curLv + 1})"
                    : (pDef.HandType == HT_STRAIGHT_FLUSH ? "Rare hand (Straight Flush) — skip unless building it" : pDef.Desc);
                outList.Add(new SGShopAdvice { Offer = offer, Name = pDef.Name, Verdict = verdict, Score = rating, ProjectedGain = (long)gain, Reason = reason });
            }
            else if (offer.Kind == "tarot" && _tarotById.TryGetValue(offer.ItemId, out var tDef))
            {
                int rating = tDef.Type == 4 ? (state.Money >= 10 ? 75 : 35) : tDef.Type is 16 or 11 or 10 or 19 ? 52 : 24;
                string verdict = rating >= 65 ? "MUST BUY" : rating >= 38 ? "STRONG BUY" : "SITUATIONAL";
                outList.Add(new SGShopAdvice { Offer = offer, Name = tDef.Name, Verdict = verdict, Score = rating, Reason = tDef.Desc });
            }
        }
        return outList.OrderByDescending(x => x.Score).ToList();
    }

    /// <summary>
    /// Interest-aware shop reroll advisor (Silver Palace gives +1 Interest per 5 Insider Info, capped at 25 = +5/rd).
    /// Prevents over-rerolling when it would break your interest bracket or leave you unable to afford a find.
    /// </summary>
    public (string Badge, string Reason, bool ShouldReroll) EvaluateShopReroll(
        SGRunState state, List<SGShopAdvice> advices, int rerollCost)
    {
        int money = state.Money;
        int curInterest = Math.Min(5, money / 5);
        int afterReroll = money - rerollCost;
        int afterInterest = Math.Min(5, Math.Max(0, afterReroll) / 5);
        bool hasSlot = state.Jokers.Count < GetMaxJokerSlots(state);

        // 1. Always buy an affordable MUST BUY or STRONG BUY before considering a reroll
        var bestAffordable = advices.FirstOrDefault(a =>
            a.Offer.Price <= money && a.Verdict is "MUST BUY" or "STRONG BUY");
        if (bestAffordable != null)
            return ("BUY FIRST", $"Grab {bestAffordable.Name} (${bestAffordable.Offer.Price}) before rerolling.", false);

        // 2. Can't afford to reroll AND still buy anything decent
        if (afterReroll < 4)
            return ("SAVE · DON'T REROLL", $"${money} left — rerolling (${rerollCost}) leaves only ${Math.Max(0, afterReroll)} (too low to buy).", false);

        // 3. Hard cap against over-rerolling when escalating cost gets steep
        if (rerollCost >= 6 && afterReroll < 25)
            return ("STOP REROLLING", $"Reroll cost is ${rerollCost} now — save ${money} (+{curInterest}/rd interest) for next shop.", false);

        // 4. Above 25 Insider Info cap -> excess gold earns ZERO extra interest! Great time to fish!
        if (afterReroll >= 25 && rerollCost <= 6)
            return ($"REROLL (${rerollCost})", $"Above 25 cap! Keeps max +5/rd interest with ${afterReroll} left to buy.", true);

        // 5. Same interest bracket (e.g., $19 -> $15 keeps +3/rd interest) and we still need Informants
        if (afterInterest == curInterest && afterReroll >= 5 && rerollCost <= 5 && hasSlot)
            return ($"SAFE 1× REROLL (${rerollCost})", $"Keeps +{curInterest}/rd interest bracket (${money} → ${afterReroll}) with open Informant slot.", true);

        // 6. Protect interest threshold! Don't break $10/$15/$20/$25 unless desperate (0 Informants and plenty of gold)
        if (afterInterest < curInterest)
        {
            if (state.Jokers.Count == 0 && afterReroll >= 6 && rerollCost <= 4)
                return ($"1× REROLL (${rerollCost})", $"0 Informants equipped — worth 1 cheap reroll to kickstart your build.", true);

            return ("SAVE FOR INTEREST", $"Rerolling drops interest +{curInterest} → +{afterInterest}/rd. Keep ${money} & click Next Round.", false);
        }

        return ("SKIP REROLL", $"Save ${money} (+{curInterest}/rd interest) for next round's free shop.", false);
    }

    public sealed class WaxSealAdvice
    {
        public int TarotId { get; init; }
        public string SealName { get; init; } = "";
        public List<SGCard> TargetCards { get; init; } = new();
        public long ScoreGain { get; init; }
        public long NewBestScore { get; init; }
        public bool ClearsTarget { get; init; }
        public string Summary { get; init; } = "";
    }

    /// <summary>
    /// Simulates every held Wax Seal against every card (or best card pair) in your current hand
    /// to tell you which Wax Seal + target card gives the biggest immediate score boost or value!
    /// </summary>
    public WaxSealAdvice? EvaluateHeldWaxSeals(SGRunState state, List<int> heldTarotIds)
    {
        if (heldTarotIds.Count == 0 || state.Hand.Count == 0) return null;

        var baseTop = FindBestPlays(state, 1).FirstOrDefault();
        long baseScore = baseTop?.TotalScore ?? 0;
        var basePlaySet = baseTop?.PlayedCards.Select(c => c.Uid).ToHashSet() ?? new HashSet<string>();

        WaxSealAdvice? best = null;

        foreach (int tid in heldTarotIds.Distinct())
        {
            var tDef = GetTarot(tid);
            if (tDef == null) continue;

            // Economy seal: Data Leak (doubles Insider Info!)
            if (tDef.Type == 4)
            {
                if (state.Money >= 8)
                {
                    int gainMoney = Math.Min(state.Money, 20);
                    var adv = new WaxSealAdvice
                    {
                        TarotId = tid,
                        SealName = tDef.Name,
                        ScoreGain = 1,
                        NewBestScore = baseScore,
                        Summary = $"Use {tDef.Name} now for +{gainMoney} Insider Info!",
                    };
                    if (best == null) best = adv;
                }
                continue;
            }

            // Decay (Type 19): Destroy up to 2 weakest non-playing cards to thin deck & trigger Assassin/Thief/Spy!
            if (tDef.Type == 19)
            {
                var nonPlaying = state.Hand
                    .Where(c => !basePlaySet.Contains(c.Uid) && c.Enhancement == 0 && c.Edition == 0)
                    .OrderBy(c => BaseChips(c.Rank))
                    .Take(2)
                    .ToList();
                if (nonPlaying.Count > 0)
                {
                    bool hasDestroySynergy = state.Jokers.Any(j => j.JokerId is 65 or 66 or 67);
                    var adv = new WaxSealAdvice
                    {
                        TarotId = tid,
                        SealName = tDef.Name,
                        TargetCards = nonPlaying,
                        ScoreGain = hasDestroySynergy ? 250 : 10,
                        NewBestScore = baseScore,
                        Summary = $"Use {tDef.Name} on {string.Join(" ", nonPlaying.Select(c => c.ShortLabel))} to thin deck" +
                                  (hasDestroySynergy ? " (+scales your Informant!)" : " (improves future draws)"),
                    };
                    if (best == null || adv.ScoreGain > best.ScoreGain) best = adv;
                }
                continue;
            }

            // Bind (Type 6): Put Gold (+3 Insider Info held) on a card you are NOT playing this hand!
            if (tDef.Type == 12)
            {
                var heldTarget = state.Hand.FirstOrDefault(c => !basePlaySet.Contains(c.Uid) && c.Enhancement == 0);
                if (heldTarget != null)
                {
                    var adv = new WaxSealAdvice
                    {
                        TarotId = tid,
                        SealName = tDef.Name,
                        TargetCards = new List<SGCard> { heldTarget },
                        ScoreGain = 15,
                        NewBestScore = baseScore,
                        Summary = $"Use {tDef.Name} (Bind) on {heldTarget.ShortLabel} & hold in hand for +3 Insider Info",
                    };
                    if (best == null || adv.ScoreGain > best.ScoreGain) best = adv;
                }
                continue;
            }

            // Direct scoring Wax Seals (Enhancements, Editions, Suit Changers, Fission) -> simulate exact new Best Play!
            // Build candidate modifications for each card in hand
            for (int i = 0; i < state.Hand.Count; i++)
            {
                var target = state.Hand[i];
                var simHand = state.Hand.Select(c => c.Clone()).ToList();
                var mod = simHand[i];
                string actionNote;

                switch (tDef.Type)
                {
                    case 1: mod.Enhancement = 1; actionNote = "Bellow +4 Mult"; break;
                    case 2: mod.Enhancement = 2; actionNote = "Seize +30 Chips"; break;
                    case 3: mod.Enhancement = 3; actionNote = "Morph Wild"; break;
                    case 5: mod.Suit = 3; actionNote = "→ Snowflake"; break;
                    case 6: mod.Suit = 4; actionNote = "→ Feather"; break;
                    case 7: mod.Suit = 2; actionNote = "→ Rose"; break;
                    case 8: mod.Suit = 1; actionNote = "→ Moon"; break;
                    case 9: mod.Enhancement = 8; actionNote = "Chaos +50 Chips"; break;
                    case 10: mod.Enhancement = 5; actionNote = "Lurk ×1.5 held"; break;
                    case 11: mod.Enhancement = 4; actionNote = "Sacrifice ×2 Mult"; break;
                    case 13: mod.Enhancement = 7; actionNote = "Chance"; break;
                    case 14: mod.Edition = 1; actionNote = "Fear +50 Chips"; break;
                    case 15: mod.Edition = 2; actionNote = "Cunning +10 Mult"; break;
                    case 16: mod.Edition = 3; actionNote = "Delight ×1.5 Mult"; break;
                    case 17:
                        simHand.Add(new SGCard { Suit = target.Suit, Rank = target.Rank, Enhancement = target.Enhancement, Edition = target.Edition });
                        actionNote = "Duplicate";
                        break;
                    default:
                        continue;
                }

                var simState = new SGRunState
                {
                    CharacterId = state.CharacterId,
                    Hand = simHand,
                    Jokers = state.Jokers,
                    HandLevels = state.HandLevels,
                    HandsRemaining = state.HandsRemaining,
                    DiscardsRemaining = state.DiscardsRemaining,
                    Money = state.Money,
                    CurrentScore = state.CurrentScore,
                    TargetScore = state.TargetScore,
                    UseExpectedLucky = state.UseExpectedLucky,
                };

                var simBest = FindBestPlays(simState, 1).FirstOrDefault();
                if (simBest == null) continue;
                long gain = simBest.TotalScore - baseScore;
                if (gain > 0 && (best == null || gain > best.ScoreGain))
                {
                    best = new WaxSealAdvice
                    {
                        TarotId = tid,
                        SealName = tDef.Name,
                        TargetCards = new List<SGCard> { target },
                        ScoreGain = gain,
                        NewBestScore = simBest.TotalScore,
                        ClearsTarget = simBest.ClearsTarget && !(baseTop?.ClearsTarget ?? false),
                        Summary = $"Use {tDef.Name} ({actionNote}) on {target.ShortLabel} → {simBest.TotalScore:N0} (+{gain:N0} pts)" +
                                  (simBest.ClearsTarget && !(baseTop?.ClearsTarget ?? false) ? " · CLEARS BLIND!" : ""),
                    };
                }
            }
        }

        return best;
    }

    private static SGRunState CloneStateWithJokers(SGRunState st, List<SGEquippedJoker> jokers) => new()
    {
        CharacterId = st.CharacterId, Hand = st.Hand, Jokers = jokers, HandLevels = st.HandLevels,
        HandsRemaining = st.HandsRemaining, DiscardsRemaining = st.DiscardsRemaining,
        Money = st.Money, CurrentScore = st.CurrentScore, TargetScore = st.TargetScore, UseExpectedLucky = st.UseExpectedLucky
    };
}
