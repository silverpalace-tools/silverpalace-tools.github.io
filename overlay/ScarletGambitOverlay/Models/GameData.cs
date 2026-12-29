using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace ScarletGambitOverlay.Models;

public sealed class SGDataset
{
    [JsonPropertyName("constants")] public SGConstants Constants { get; set; } = new();
    [JsonPropertyName("suits")] public List<SGSuitDef> Suits { get; set; } = new();
    [JsonPropertyName("hands")] public List<SGHandDef> Hands { get; set; } = new();
    [JsonPropertyName("enhancements")] public List<SGEnhancementDef> Enhancements { get; set; } = new();
    [JsonPropertyName("editions")] public List<SGEditionDef> Editions { get; set; } = new();
    [JsonPropertyName("characters")] public List<SGCharacterDef> Characters { get; set; } = new();
    [JsonPropertyName("jokers")] public List<SGJokerDef> Jokers { get; set; } = new();
    [JsonPropertyName("planets")] public List<SGPlanetDef> Planets { get; set; } = new();
    [JsonPropertyName("tarots")] public List<SGTarotDef> Tarots { get; set; } = new();
    [JsonPropertyName("stages")] public List<SGStageDef> Stages { get; set; } = new();

    public static SGDataset LoadEmbedded()
    {
        var asm = Assembly.GetExecutingAssembly();
        string? resName = asm.GetManifestResourceNames()
            .FirstOrDefault(n => n.EndsWith("scarletGambitData.json", StringComparison.OrdinalIgnoreCase));
        if (resName == null)
            throw new InvalidOperationException("Embedded scarletGambitData.json resource not found.");
        using var stream = asm.GetManifestResourceStream(resName)!;
        return JsonSerializer.Deserialize<SGDataset>(stream) ?? new SGDataset();
    }
}

public sealed class SGConstants
{
    [JsonPropertyName("initialMoney")] public int InitialMoney { get; set; } = 5;
    [JsonPropertyName("maxJokerSlots")] public int MaxJokerSlots { get; set; } = 5;
    [JsonPropertyName("foilChips")] public int FoilChips { get; set; } = 50;
    [JsonPropertyName("holographicMult")] public int HolographicMult { get; set; } = 10;
    [JsonPropertyName("polychromeMult")] public double PolychromeMult { get; set; } = 1.5;
}

public sealed class SGSuitDef
{
    [JsonPropertyName("id")] public int Id { get; set; }
    [JsonPropertyName("key")] public string Key { get; set; } = "";
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("color")] public string Color { get; set; } = "#e2e8f0";
}

public sealed class SGHandDef
{
    [JsonPropertyName("type")] public int Type { get; set; }
    [JsonPropertyName("priority")] public int Priority { get; set; }
    [JsonPropertyName("minCards")] public int MinCards { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("baseChips")] public int BaseChips { get; set; }
    [JsonPropertyName("baseMult")] public int BaseMult { get; set; }
    [JsonPropertyName("growthChips")] public int GrowthChips { get; set; }
    [JsonPropertyName("growthMult")] public int GrowthMult { get; set; }
}

public sealed class SGEnhancementDef
{
    [JsonPropertyName("id")] public int Id { get; set; }
    [JsonPropertyName("type")] public int Type { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("desc")] public string Desc { get; set; } = "";
}

public sealed class SGEditionDef
{
    [JsonPropertyName("id")] public int Id { get; set; }
    [JsonPropertyName("key")] public string Key { get; set; } = "";
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("desc")] public string Desc { get; set; } = "";
    [JsonPropertyName("color")] public string Color { get; set; } = "#94a3b8";
}

public sealed class SGCharacterDef
{
    [JsonPropertyName("id")] public int Id { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("desc")] public string Desc { get; set; } = "";
}

public sealed class SGJokerScalingMeta
{
    [JsonPropertyName("scaling")] public string Scaling { get; set; } = "";
    [JsonPropertyName("label")] public string Label { get; set; } = "";
}

public sealed class SGJokerDef
{
    [JsonPropertyName("id")] public int Id { get; set; }
    [JsonPropertyName("type")] public int Type { get; set; }
    [JsonPropertyName("quality")] public int Quality { get; set; }
    [JsonPropertyName("buyPrices")] public List<int> BuyPrices { get; set; } = new();
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("desc")] public string Desc { get; set; } = "";
    [JsonPropertyName("scaling")] public SGJokerScalingMeta? Scaling { get; set; }
    public override string ToString() => $"{Name} (${BuyPrices.FirstOrDefault(5)})";
}

public sealed class SGPlanetDef
{
    [JsonPropertyName("id")] public int Id { get; set; }
    [JsonPropertyName("handType")] public int HandType { get; set; }
    [JsonPropertyName("buyPrice")] public int BuyPrice { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("desc")] public string Desc { get; set; } = "";
}

public sealed class SGTarotDef
{
    [JsonPropertyName("id")] public int Id { get; set; }
    [JsonPropertyName("type")] public int Type { get; set; }
    [JsonPropertyName("buyPrice")] public int BuyPrice { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("desc")] public string Desc { get; set; } = "";
}

public sealed class SGStageRound
{
    [JsonPropertyName("round")] public int Round { get; set; }
    [JsonPropertyName("goal")] public int Goal { get; set; }
}

public sealed class SGStageDef
{
    [JsonPropertyName("id")] public int Id { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("rounds")] public List<SGStageRound> Rounds { get; set; } = new();
}

public sealed class SGCard
{
    public string Uid { get; set; } = Guid.NewGuid().ToString("N")[..8];
    public int Suit { get; set; } // 1=Moon, 2=Rose, 3=Snowflake, 4=Feather
    public int Rank { get; set; } // 1=A, 2..10, 11=J, 12=Q, 13=K
    public int Enhancement { get; set; } // 0..8
    public int Edition { get; set; } // 0..3
    // Optional detected on-screen rectangle (relative to game window) for glowing overlay highlights!
    public System.Windows.Rect? ScreenBox { get; set; }

    public string ShortLabel
    {
        get
        {
            if (Enhancement == 8) return "Chaos";
            string r = Rank switch { 1 => "A", 11 => "J", 12 => "Q", 13 => "K", _ => Rank.ToString() };
            string s = Suit switch { 1 => "☾", 2 => "❀", 3 => "❄", 4 => "♣", _ => "?" };
            return $"{r}{s}";
        }
    }

    public SGCard Clone() => new()
    {
        Uid = Uid,
        Suit = Suit,
        Rank = Rank,
        Enhancement = Enhancement,
        Edition = Edition,
        ScreenBox = ScreenBox,
    };
}

public sealed class SGEquippedJoker
{
    public string Uid { get; set; } = Guid.NewGuid().ToString("N")[..8];
    public int JokerId { get; set; }
    public int Edition { get; set; }
    public int Stacks { get; set; }
}

public sealed class SGRunState
{
    public int CharacterId { get; set; } = 1;
    public List<SGCard> Hand { get; set; } = new();
    public List<SGEquippedJoker> Jokers { get; set; } = new();
    public Dictionary<int, int> HandLevels { get; set; } = new();
    public int HandsRemaining { get; set; } = 4;
    public int DiscardsRemaining { get; set; } = 4;
    public int Money { get; set; } = 10;
    public int CurrentScore { get; set; }
    public int TargetScore { get; set; } = 300;
    public bool UseExpectedLucky { get; set; } = true;
}

public sealed class SGPlayEvaluation
{
    public List<SGCard> PlayedCards { get; set; } = new();
    public List<SGCard> HeldCards { get; set; } = new();
    public int HandType { get; set; }
    public string HandName { get; set; } = "";
    public int HandLevel { get; set; } = 1;
    public HashSet<string> ScoringUids { get; set; } = new();
    public int FinalChips { get; set; }
    public double FinalMult { get; set; }
    public long TotalScore { get; set; }
    public bool ClearsTarget { get; set; }
}

public sealed class SGReorderSuggestion
{
    public bool Improved { get; set; }
    public long CurrentScore { get; set; }
    public long BestScore { get; set; }
    public long Gain => BestScore - CurrentScore;
    public List<string> BestOrderUids { get; set; } = new();
}

public sealed class SGDiscardRecommendation
{
    public List<SGCard> DiscardCards { get; set; } = new();
    public long ExpectedNextScore { get; set; }
    public long ExpectedGain { get; set; }
    public string Reason { get; set; } = "";
}

public sealed class SGShopOffer
{
    public string Kind { get; set; } = "joker"; // joker | planet | tarot
    public int ItemId { get; set; }
    public int Edition { get; set; }
    public int Price { get; set; }
    public System.Windows.Rect? ScreenBox { get; set; }
}

public sealed class SGShopAdvice
{
    public SGShopOffer Offer { get; set; } = new();
    public string Name { get; set; } = "";
    public string Verdict { get; set; } = "SKIP";
    public int Score { get; set; }
    public long ProjectedGain { get; set; }
    public string Reason { get; set; } = "";
}
