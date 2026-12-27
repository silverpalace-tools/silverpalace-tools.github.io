<#
Gets Silver Palace Revelation Records using your saved PC login,
fetches all pull pages, saves sp_pulls_<UID>.json in the sp_pull_tracker format,
and copies the full JSON string to your clipboard.
#>
[CmdletBinding()]
param()

[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'

$discordUrl = 'https://discord.gg/DFKG4nqUD4'

$loginApi = 'https://login.elementagames.com/v3/api/v3/passport'
$loginPublicKey = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEkd8yy112w3su3dipez5r14KmsZ1U7Yz4lWB6KOwQgbSg5i2/c6c1qwPaVvNngZq5TNw6itYAlIn7U5MrLcT5GQ=='
$loginExpiredCodes = @('401', '1001', '1028')

$historySignKey = 'x8flJNZFMnUbEoJtueR2cyr0ytNEfs7h'
$listPath = '/server/index.php/gacha/get_list'

$banners = @(
    @{ PoolId = '2001'; Name = 'Limited-Time Repertoire' }
    @{ PoolId = '3001'; Name = 'Limited-Time Monologue' }
    @{ PoolId = '1001'; Name = 'Standard Repertoire' }
    @{ PoolId = '1002'; Name = 'Standard Monologue' }
    @{ PoolId = '4001'; Name = 'Debut Performance' }
)

$servers = @{
    '976' = @{ Name = 'Asia'; Region = 'asia'; UtcOffset = 28800 }
    '977' = @{ Name = 'HK, MO, TW'; Region = 'hmt'; UtcOffset = 28800 }
    '978' = @{ Name = 'Europe'; Region = 'eu'; UtcOffset = 3600 }
    '979' = @{ Name = 'Americas'; Region = 'na'; UtcOffset = -18000 }
}

$helperSource = @'
using System;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;

public static class TmpSpStore
{
    public static Dictionary<string, byte[]> Read(byte[] data, byte[] meta)
    {
        Dictionary<string, byte[]> values = new Dictionary<string, byte[]>();
        int end = 4 + UsedSize(data, meta);
        int pos = 4;
        int length;
        if (!TryReadLength(data, end, ref pos, out length)) return values;

        while (pos < end)
        {
            byte[] key, value;
            if (!TryReadBlock(data, end, ref pos, out key) || !TryReadBlock(data, end, ref pos, out value)) break;
            if (key.Length == 0) break;
            string name = Encoding.UTF8.GetString(key);
            if (value.Length == 0) values.Remove(name);
            else values[name] = value;
        }
        return values;
    }

    public static string Text(Dictionary<string, byte[]> values, string name)
    {
        byte[] value, text;
        int pos = 0;
        if (!values.TryGetValue(name, out value)) return "";
        return TryReadBlock(value, value.Length, ref pos, out text) ? Encoding.UTF8.GetString(text) : "";
    }

    private static int UsedSize(byte[] data, byte[] meta)
    {
        if (data.Length < 8 || meta.Length < 40) throw new InvalidOperationException("the login data file is incomplete");
        uint[] sizes = { BitConverter.ToUInt32(meta, 28), BitConverter.ToUInt32(data, 0), BitConverter.ToUInt32(meta, 32) };
        uint[] checksums = { BitConverter.ToUInt32(meta, 0), BitConverter.ToUInt32(meta, 0), BitConverter.ToUInt32(meta, 36) };
        int fallback = 0;
        for (int i = 0; i < sizes.Length; i++)
        {
            if (sizes[i] == 0 || sizes[i] > data.Length - 4) continue;
            if (Crc32(data, 4, (int)sizes[i]) == checksums[i]) return (int)sizes[i];
            if (fallback == 0) fallback = (int)sizes[i];
        }
        return fallback;
    }

    private static bool TryReadLength(byte[] data, int end, ref int pos, out int length)
    {
        long value = 0;
        length = 0;
        for (int shift = 0; shift < 35 && pos < end; shift += 7)
        {
            byte b = data[pos++];
            value |= (long)(b & 0x7F) << shift;
            if ((b & 0x80) != 0) continue;
            if (value > int.MaxValue) return false;
            length = (int)value;
            return true;
        }
        return false;
    }

    private static bool TryReadBlock(byte[] data, int end, ref int pos, out byte[] block)
    {
        int length;
        block = null;
        if (!TryReadLength(data, end, ref pos, out length) || length > end - pos) return false;
        block = new byte[length];
        Buffer.BlockCopy(data, pos, block, 0, length);
        pos += length;
        return true;
    }

    private static uint Crc32(byte[] data, int offset, int count)
    {
        uint crc = 0xFFFFFFFF;
        for (int i = offset; i < offset + count; i++)
        {
            crc ^= data[i];
            for (int bit = 0; bit < 8; bit++) crc = (crc >> 1) ^ ((crc & 1) * 0xEDB88320);
        }
        return ~crc;
    }
}

public static class TmpSpGcm
{
    private const int NonceSize = 12;
    private const int TagSize = 16;

    public static byte[] Encrypt(byte[] key, byte[] nonce, byte[] plain)
    {
        if (nonce.Length != NonceSize) throw new ArgumentException("nonce");
        byte[] message = new byte[NonceSize + plain.Length + TagSize];
        Buffer.BlockCopy(nonce, 0, message, 0, NonceSize);
        Buffer.BlockCopy(plain, 0, message, NonceSize, plain.Length);
        using (Aes aes = CreateBlockCipher(key))
        using (ICryptoTransform cipher = aes.CreateEncryptor())
        {
            ApplyKeystream(cipher, message, plain.Length);
            Buffer.BlockCopy(ComputeTag(cipher, message, plain.Length), 0, message, NonceSize + plain.Length, TagSize);
        }
        return message;
    }

    public static byte[] Decrypt(byte[] key, byte[] message)
    {
        int count = message.Length - NonceSize - TagSize;
        if (count < 0) throw new CryptographicException("The server's answer is too short.");
        byte[] work = (byte[])message.Clone();
        using (Aes aes = CreateBlockCipher(key))
        using (ICryptoTransform cipher = aes.CreateEncryptor())
        {
            byte[] tag = ComputeTag(cipher, work, count);
            int difference = 0;
            for (int i = 0; i < TagSize; i++) difference |= tag[i] ^ work[NonceSize + count + i];
            if (difference != 0) throw new CryptographicException("The server's answer could not be verified.");
            ApplyKeystream(cipher, work, count);
        }
        byte[] plain = new byte[count];
        Buffer.BlockCopy(work, NonceSize, plain, 0, count);
        return plain;
    }

    private static Aes CreateBlockCipher(byte[] key)
    {
        Aes aes = Aes.Create();
        aes.Mode = CipherMode.ECB;
        aes.Padding = PaddingMode.None;
        aes.Key = key;
        return aes;
    }

    private static byte[] EncryptCounter(ICryptoTransform cipher, byte[] message, uint counter)
    {
        byte[] block = new byte[16];
        Buffer.BlockCopy(message, 0, block, 0, NonceSize);
        for (int i = 0; i < 4; i++) block[15 - i] = (byte)(counter >> (8 * i));
        return cipher.TransformFinalBlock(block, 0, 16);
    }

    private static void ApplyKeystream(ICryptoTransform cipher, byte[] message, int count)
    {
        byte[] stream = null;
        for (int i = 0; i < count; i++)
        {
            if (i % 16 == 0) stream = EncryptCounter(cipher, message, (uint)(i / 16) + 2);
            message[NonceSize + i] ^= stream[i % 16];
        }
    }

    private static byte[] ComputeTag(ICryptoTransform cipher, byte[] message, int count)
    {
        byte[] hashKey = cipher.TransformFinalBlock(new byte[16], 0, 16);
        ulong keyHigh = ReadBigEndian(hashKey, 0), keyLow = ReadBigEndian(hashKey, 8);
        ulong high = 0, low = 0;
        for (int offset = 0; offset < count; offset += 16)
        {
            byte[] block = new byte[16];
            Buffer.BlockCopy(message, NonceSize + offset, block, 0, Math.Min(16, count - offset));
            high ^= ReadBigEndian(block, 0);
            low ^= ReadBigEndian(block, 8);
            Multiply(ref high, ref low, keyHigh, keyLow);
        }
        low ^= (ulong)count * 8;
        Multiply(ref high, ref low, keyHigh, keyLow);

        byte[] tag = EncryptCounter(cipher, message, 1);
        for (int i = 0; i < 8; i++)
        {
            tag[i] ^= (byte)(high >> (56 - 8 * i));
            tag[8 + i] ^= (byte)(low >> (56 - 8 * i));
        }
        return tag;
    }

    private static void Multiply(ref ulong high, ref ulong low, ulong keyHigh, ulong keyLow)
    {
        ulong resultHigh = 0, resultLow = 0;
        for (int i = 0; i < 128; i++)
        {
            ulong bit = i < 64 ? high >> (63 - i) : low >> (127 - i);
            if ((bit & 1) != 0) { resultHigh ^= keyHigh; resultLow ^= keyLow; }
            bool carry = (keyLow & 1) != 0;
            keyLow = (keyLow >> 1) | (keyHigh << 63);
            keyHigh >>= 1;
            if (carry) keyHigh ^= 0xE100000000000000;
        }
        high = resultHigh;
        low = resultLow;
    }

    private static ulong ReadBigEndian(byte[] data, int offset)
    {
        ulong value = 0;
        for (int i = 0; i < 8; i++) value = (value << 8) | data[offset + i];
        return value;
    }
}
'@

function Read-SharedFileBytes {
    param ([string]$Path)

    $stream = [System.IO.File]::Open($Path, 'Open', 'Read', 'ReadWrite, Delete')
    try {
        $memory = New-Object System.IO.MemoryStream
        $stream.CopyTo($memory)
        return , $memory.ToArray()
    }
    finally {
        $stream.Dispose()
    }
}

function Get-DataFolders {
    param ([string]$Folder)

    $level = @("$Folder".Trim().Trim('"').Replace('/', '\') | Where-Object { $_ })
    for ($depth = 0; $depth -le 3 -and $level.Count -gt 0; $depth++) {
        $found = @(foreach ($parent in $level) {
            foreach ($sub in @('Saved', 'SilverPalace\Saved')) {
                $data = "$($parent.TrimEnd('\'))\$sub\HeSDKGlobal\Data"
                if (@('HeSDK', 'HeSDK.crc', '.kv_mk.bin' | Where-Object { -not (Test-Path -LiteralPath "$data\$_") }).Count -eq 0) {
                    $data
                }
            }
        })
        if ($found.Count -gt 0) {
            return $found
        }
        $level = @($level | ForEach-Object { Get-ChildItem -LiteralPath $_ -Directory -ErrorAction SilentlyContinue } | ForEach-Object { $_.FullName })
    }
}

function Get-InstallFolders {
    Get-Process -Name 'SilverPalaceClient-Win64-Shipping' -ErrorAction SilentlyContinue |
        Where-Object { $_.Path } |
        ForEach-Object { Split-Path (Split-Path (Split-Path $_.Path)) }

    Get-ChildItem -Path "$env:APPDATA\*SilverPalaceLauncher*\game_install_binding.conf.dat" -ErrorAction SilentlyContinue |
        ForEach-Object {
            foreach ($match in [regex]::Matches([System.IO.File]::ReadAllText($_.FullName), '"SilverPalacer?Path"\s*:\s*("(?:[^"\\]|\\.)*")')) {
                ConvertFrom-Json $match.Groups[1].Value
            }
        }

    Get-ItemProperty -ErrorAction SilentlyContinue -Path @(
        'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
        'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
        'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
    ) | Where-Object { $_.DisplayName -like '*Silver*Palace*' } | ForEach-Object { $_.InstallLocation }

    foreach ($drive in [System.IO.DriveInfo]::GetDrives()) {
        if ($drive.DriveType -ne 'Fixed' -or -not $drive.IsReady) { continue }
        foreach ($parent in @('', 'Program Files\', 'Program Files (x86)\', 'Games\', 'Epic Games\', 'Program Files\Epic Games\')) {
            Get-ChildItem -Path "$($drive.Name)$parent*Silver*Palace*" -Directory -ErrorAction SilentlyContinue |
                ForEach-Object { $_.FullName }
        }
    }
}

function Unprotect-SavedLogin {
    param ([string]$DataFolder, [string]$Encrypted)

    $lockedKey = Read-SharedFileBytes (Join-Path $DataFolder '.kv_mk.bin')
    try {
        $masterKey = [System.Security.Cryptography.ProtectedData]::Unprotect($lockedKey, $null, 'CurrentUser')
    }
    catch {
        throw 'Windows could not unlock the saved login. Run this script on the PC and Windows user you play with.'
    }

    $sha256 = [System.Security.Cryptography.SHA256]::Create()
    $aes = [System.Security.Cryptography.Aes]::Create()
    try {
        $hash = [BitConverter]::ToString($sha256.ComputeHash($masterKey)).Replace('-', '').ToLowerInvariant()
        $aes.Key = [System.Text.Encoding]::ASCII.GetBytes($hash.Substring(0, 24))
        $aes.IV = [System.Text.Encoding]::ASCII.GetBytes($hash.Substring(24, 16))
        $data = [Convert]::FromBase64String($Encrypted)
        $plain = $aes.CreateDecryptor().TransformFinalBlock($data, 0, $data.Length)
    }
    finally {
        $aes.Dispose()
        $sha256.Dispose()
    }
    return [System.Text.Encoding]::UTF8.GetString($plain) | ConvertFrom-Json
}

function Get-DeviceId {
    $deviceId = Get-ItemProperty -ErrorAction SilentlyContinue -Path @(
        'HKLM:\SOFTWARE\Happyelements\*'
        'HKCU:\SOFTWARE\Happyelements\*'
        'HKLM:\SOFTWARE\WOW6432Node\Happyelements\*'
    ) | Where-Object { $_.PSChildName -like '*SilverPalace*' -and $_.DeviceUDID } | Select-Object -First 1 -ExpandProperty DeviceUDID
    if (-not $deviceId) {
        throw 'Could not find the device id of the Silver Palace launcher. Open the launcher once, then run this script again.'
    }
    return [string]$deviceId
}

function Read-SavedLogin {
    param ([string]$DataFolder)

    $store = [TmpSpStore]::Read(
        (Read-SharedFileBytes (Join-Path $DataFolder 'HeSDK')),
        (Read-SharedFileBytes (Join-Path $DataFolder 'HeSDK.crc'))
    )
    $encrypted = [TmpSpStore]::Text($store, 'HeSDKAccount.HeSDKUserInfo_onekey')
    if (-not $encrypted) { return $null }

    $login = Unprotect-SavedLogin $DataFolder $encrypted
    if (-not $login.ChannelToken -or -not $login.HeiToken) { return $null }

    $userId = [TmpSpStore]::Text($store, 'HeSDKUserInfo.HeSDKGameUserId')
    $gameVersion = [TmpSpStore]::Text($store, 'HeSDKMetaInfo.LastVersion')
    return @{
        ChannelToken = [string]$login.ChannelToken
        HeiToken     = [string]$login.HeiToken
        Channel      = if ($login.ChannelName) { [string]$login.ChannelName } else { 'email' }
        UserId       = if ($userId) { $userId } else { [string]$login.SdkUid }
        RoleId       = [TmpSpStore]::Text($store, 'HeSDKUserInfo.HeSDKGameRoleId')
        WorldId      = [TmpSpStore]::Text($store, 'HeSDKUserInfo.HeSDKGameServerId')
        GameVersion  = if ($gameVersion) { $gameVersion } else { '1.0.1.0' }
        DeviceId     = Get-DeviceId
    }
}

function Find-SavedLogin {
    $problem = $null
    $folders = @(Get-InstallFolders | ForEach-Object { Get-DataFolders $_ } | Select-Object -Unique)

    while ($true) {
        foreach ($folder in $folders) {
            try {
                $login = Read-SavedLogin $folder
                if ($login) {
                    Write-Host "Found your saved login in $folder" -ForegroundColor Green
                    return $login
                }
                $problem = 'Nobody is signed in to the game on this PC. Open the game, sign in, then run this command again.'
            }
            catch {
                $problem = $_.Exception.Message
            }
        }
        if ($problem) { throw $problem }

        Write-Host 'Could not find the game automatically.' -ForegroundColor Yellow
        $answer = Read-Host 'Enter the folder Silver Palace is installed in (or just press Enter to quit)'
        if (-not $answer) {
            throw 'The game folder was not found. Open the game and sign in at least once on this PC, then run this command again.'
        }
        $folders = @(Get-DataFolders $answer | Select-Object -Unique)
    }
}

function New-LoginSession {
    $serverKey = [Convert]::FromBase64String($loginPublicKey)
    [byte[]]$windowsHeader = 0x45, 0x43, 0x4B, 0x31, 0x20, 0, 0, 0
    [byte[]]$serverBlob = $windowsHeader + $serverKey[27..90]
    $blobFormat = [System.Security.Cryptography.CngKeyBlobFormat]::EccPublicBlob

    $imported = [System.Security.Cryptography.CngKey]::Import($serverBlob, $blobFormat)
    $exchange = New-Object System.Security.Cryptography.ECDiffieHellmanCng 256
    try {
        $exchange.KeyDerivationFunction = 'Hash'
        $exchange.HashAlgorithm = [System.Security.Cryptography.CngAlgorithm]::Sha256
        $clientBlob = $exchange.Key.Export($blobFormat)
        return @{
            Key       = $exchange.DeriveKeyMaterial($imported)
            PublicKey = [Convert]::ToBase64String([byte[]]($serverKey[0..26] + $clientBlob[8..71]))
        }
    }
    finally {
        $exchange.Dispose()
        $imported.Dispose()
    }
}

function Invoke-LoginApi {
    param ([string]$Path, [hashtable]$Body, [hashtable]$Login)

    $session = New-LoginSession
    $nonce = New-Object byte[] 12
    $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $random.GetBytes($nonce)
    $random.Dispose()

    $Body.channelToken = $Login.ChannelToken
    $Body.heiToken = $Login.HeiToken
    $json = [System.Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Compress))

    $response = Invoke-RestMethod -Uri "$loginApi/$Path" -Method Post -UseBasicParsing -TimeoutSec 20 `
        -ContentType 'application/json' -Body ([Convert]::ToBase64String([TmpSpGcm]::Encrypt($session.Key, $nonce, $json))) `
        -Headers @{
            'Lys-Service'               = 'app'
            'Lys-Client-Pub'            = $session.PublicKey
            'Lys-Request-Base64Encoded' = 'true'
            'Lys-DcAppId'               = 'silver_pcen_prod'
            'Lys-PageSource'            = 'login'
            'Lys-SessionId'             = [Guid]::NewGuid().ToString('N').ToUpperInvariant()
            'Lys-TraceId'               = [Guid]::NewGuid().ToString('N')
            'Sdk-AppId'                 = 'silver'
            'Sdk-Platform'              = 'windows'
            'Sdk-ChannelName'           = $Login.Channel
            'Sdk-GameVersion'           = $Login.GameVersion
            'Sdk-Udid'                  = $Login.DeviceId
        }

    if ([string]$response.code -in $loginExpiredCodes) {
        $expired = New-Object System.UnauthorizedAccessException 'Your saved login has expired. Open the game, sign in again, then run this command again.'
        throw $expired
    }
    if ([string]$response.code -ne '0' -or -not $response.data) {
        throw "the login server answered with code $($response.code): $($response.message)"
    }

    $answer = [TmpSpGcm]::Decrypt($session.Key, [Convert]::FromBase64String([string]$response.data))
    return [System.Text.Encoding]::UTF8.GetString($answer) | ConvertFrom-Json
}

function Get-Characters {
    param ([hashtable]$Login)

    $lastPlayed = @{ RoleId = $Login.RoleId; WorldId = $Login.WorldId; UserId = $Login.UserId; Name = '' }
    try {
        $answer = Invoke-LoginApi 'role/query' @{ roleQueryScope = 'AUTO_ASSOCIATED' } $Login
    }
    catch [System.UnauthorizedAccessException] {
        throw
    }
    catch {
        if ($lastPlayed.RoleId -and $lastPlayed.WorldId) {
            return , @($lastPlayed)
        }
        throw
    }

    $found = [ordered]@{}
    $roles = $answer.list | Where-Object { $_.appId -eq 'silver' -and $_.roleUid } |
        Sort-Object @{ Expression = { [string]$_.roleUid -eq $Login.RoleId -and [string]$_.serverId -eq $Login.WorldId }; Descending = $true },
            @{ Expression = { [long]$_.updatedAt }; Descending = $true }
    foreach ($role in $roles) {
        $id = "$($role.serverId)/$($role.roleUid)"
        if (-not $found.Contains($id)) {
            $found[$id] = @{
                RoleId  = [string]$role.roleUid
                WorldId = [string]$role.serverId
                UserId  = if ($role.sdkUid) { [string]$role.sdkUid } else { $Login.UserId }
                Name    = [string]$role.roleName
            }
        }
    }

    if ($found.Count -eq 0) {
        if (-not $lastPlayed.RoleId -or -not $lastPlayed.WorldId) {
            throw 'This account has no Silver Palace character yet.'
        }
        return , @($lastPlayed)
    }
    return , @($found.Values)
}

function Get-ServerName {
    param ([string]$WorldId)
    if ($servers.ContainsKey($WorldId)) { return $servers[$WorldId].Name }
    return "server $WorldId"
}

function Select-Character {
    param ([object[]]$Characters)

    if ($Characters.Count -eq 1) { return $Characters[0] }

    Write-Host "`nThis account has more than one character:" -ForegroundColor Yellow
    for ($i = 0; $i -lt $Characters.Count; $i++) {
        $character = $Characters[$i]
        Write-Host "  $($i + 1)) UID $($character.RoleId), $(Get-ServerName $character.WorldId)  $($character.Name)"
    }
    while ($true) {
        $answer = Read-Host "Which one do you want to export? (1-$($Characters.Count), Enter = 1)"
        if (-not $answer) { return $Characters[0] }
        $number = 0
        if ([int]::TryParse($answer, [ref]$number) -and $number -ge 1 -and $number -le $Characters.Count) {
            return $Characters[$number - 1]
        }
    }
}

function Get-BannerKey {
    param ([string]$PoolId, [hashtable]$Character, [hashtable]$Login, [string]$GachaHost)

    $answer = Invoke-LoginApi 'authorize' @{ udid = $Login.DeviceId; channelName = $Login.Channel } $Login
    if (-not $answer.ticket) { throw 'the login server did not return a ticket' }

    $server = $servers[$Character.WorldId]
    $query = @(
        'inapp=1'
        'lang=c_en'
        'packtype=release'
        "pool_id=$PoolId"
        "region=$($server.Region)"
        "role_id=$([Uri]::EscapeDataString($Character.RoleId))"
        "ticket=$([Uri]::EscapeDataString([string]$answer.ticket))"
        "timeoffset=$($server.UtcOffset)"
        "timestamp=$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())"
        "udid=$([Uri]::EscapeDataString($Login.DeviceId))"
        "user_id=$([Uri]::EscapeDataString($Character.UserId))"
        "world_id=$([Uri]::EscapeDataString($Character.WorldId))"
    ) -join '&'
    $md5 = [System.Security.Cryptography.MD5]::Create()
    $sign = [BitConverter]::ToString($md5.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($query + $historySignKey))).Replace('-', '').ToLowerInvariant()
    $md5.Dispose()

    $page = Invoke-WebRequest -Uri "https://$GachaHost/gacha/redirect?$query&sign=$sign" -UseBasicParsing -TimeoutSec 20
    if ([string]$page.Content -notmatch 'GACHA_ACCESS_TOKEN\s*=\s*["'']([^"'']+)["'']') {
        throw 'the history page did not contain a key'
    }
    return $Matches[1]
}

function Invoke-GachaListPage {
    param ([string]$GachaHost, [string]$Token, [int]$Page, [string]$Cursor)

    $t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $url = "https://$GachaHost$($listPath)?page=$Page&cursor=$([Uri]::EscapeDataString($Cursor))&t=$t"

    $webRes = Invoke-WebRequest -Uri $url -Headers @{ Authorization = "Bearer $Token" } -UseBasicParsing -TimeoutSec 20
    if ($webRes.RawContentStream -is [System.IO.MemoryStream]) {
        $rawJson = [System.Text.Encoding]::UTF8.GetString($webRes.RawContentStream.ToArray())
    }
    else {
        $rawJson = $webRes.Content
    }
    return ($rawJson | ConvertFrom-Json)
}

function Get-BannerPulls {
    param ([string]$PoolId, [string]$BannerName, [string]$GachaHost, [string]$Token)

    $items = New-Object System.Collections.Generic.List[object]
    $seenCursors = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::Ordinal)
    $page = 1
    $cursor = ''

    while ($true) {
        $res = $null
        for ($retry = 1; $retry -le 5; $retry++) {
            try {
                $res = Invoke-GachaListPage -GachaHost $GachaHost -Token $Token -Page $page -Cursor $cursor
                if ($res -and [int]$res.code -eq -7429) {
                    $waitSec = $retry * 2
                    Write-Host "  ${BannerName}: rate-limited (-7429) on page $page, waiting ${waitSec}s..." -ForegroundColor Yellow
                    Start-Sleep -Seconds $waitSec
                    continue
                }
                break
            }
            catch {
                Start-Sleep -Seconds ($retry * 2)
            }
        }

        if (-not $res -or [int]$res.code -ne 0 -or -not $res.data -or -not $res.data.log_data) {
            break
        }

        $rows = @($res.data.log_data | Where-Object { $_ })
        if ($rows.Count -eq 0) { break }

        foreach ($row in $rows) {
            $items.Add([ordered]@{
                pool_type_name = [string]$row.pool_type_name
                item_name      = [string]$row.item_name
                item_type_name = [string]$row.item_type_name
                date           = [string]$row.date
                level          = [int]$row.level
            })
        }

        Write-Host "  $BannerName ($PoolId): page $page ($($items.Count) pulls)" -ForegroundColor DarkGray

        $nextCursor = [string]$res.data.next_cursor
        if ([string]::IsNullOrWhiteSpace($nextCursor) -or -not $seenCursors.Add($nextCursor)) {
            break
        }

        $cursor = $nextCursor
        $page++
        Start-Sleep -Milliseconds 800
    }

    return , $items.ToArray()
}

function Copy-ToClipboard {
    param ([string]$Text)

    try {
        Set-Clipboard -Value $Text -ErrorAction Stop
        return $true
    }
    catch {
        try {
            Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
            [System.Windows.Forms.Clipboard]::SetText($Text)
            return $true
        }
        catch {
            return $false
        }
    }
}

function Invoke-Main {
    $ErrorActionPreference = 'Stop'

    try {
        Add-Type -AssemblyName System.Security
        if (-not ('TmpSpGcm' -as [type])) {
            Add-Type -TypeDefinition $helperSource -Language CSharp
        }

        Write-Host "`nLooking for your Silver Palace login on this PC..." -ForegroundColor Yellow
        $login = Find-SavedLogin
        $character = Select-Character (Get-Characters $login)
        if (-not $servers.ContainsKey($character.WorldId)) {
            throw "Server $($character.WorldId) is not supported yet."
        }
        Write-Host "Account: UID $($character.RoleId), $(Get-ServerName $character.WorldId)" -ForegroundColor Green

        $gachaHost = "pd-release-$($servers[$character.WorldId].Region)-gacha.silverpalacegame.com"
        $results = [ordered]@{}
        $totalPulls = 0

        Write-Host "`nFetching all banner pulls..." -ForegroundColor Yellow
        foreach ($banner in $banners) {
            try {
                $token = Get-BannerKey $banner.PoolId $character $login $gachaHost
                $pulls = Get-BannerPulls -PoolId $banner.PoolId -BannerName $banner.Name -GachaHost $gachaHost -Token $token
                $results[$banner.PoolId] = [object[]]$pulls
                $totalPulls += $pulls.Count
                Write-Host "  $($banner.Name): $($pulls.Count) pulls" -ForegroundColor Green
                Start-Sleep -Milliseconds 1200
            }
            catch [System.UnauthorizedAccessException] {
                throw
            }
            catch {
                Write-Host "  $($banner.Name): skipped, $($_.Exception.Message)" -ForegroundColor Yellow
            }
        }

        if ($results.Count -eq 0) {
            throw 'No banner data could be fetched. Open the game, check that you are signed in, then try again.'
        }

        $exportPayload = [ordered]@{
            uid    = [string]$character.RoleId
            region = [string]$servers[$character.WorldId].Region
            pools  = $results
        }
        $json = $exportPayload | ConvertTo-Json -Depth 6

        $safeUid = ($character.RoleId -replace '[\\/:*?"<>|]', '')
        if ([string]::IsNullOrWhiteSpace($safeUid)) { $safeUid = Get-Date -Format 'yyyyMMdd_HHmmss' }

        $outDir = (Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders' -Name '{374DE290-123F-4565-9164-39C4925E467B}' -ErrorAction SilentlyContinue).'{374DE290-123F-4565-9164-39C4925E467B}'
        if (-not [string]::IsNullOrWhiteSpace($outDir)) {
            $outDir = [Environment]::ExpandEnvironmentVariables($outDir)
        }
        if ([string]::IsNullOrWhiteSpace($outDir) -or -not (Test-Path -LiteralPath $outDir)) {
            $outDir = Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Downloads'
        }
        if ([string]::IsNullOrWhiteSpace($outDir) -or -not (Test-Path -LiteralPath $outDir)) {
            $outDir = (Get-Location).Path
        }
        $outPath = Join-Path $outDir "sp_pulls_$safeUid.json"

        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::WriteAllText($outPath, $json, $utf8NoBom)

        Write-Host "`nSaved $totalPulls total pulls to: $outPath" -ForegroundColor Green

        if (Copy-ToClipboard $json) {
            Write-Host "JSON string ($($json.Length) chars) copied to clipboard!" -ForegroundColor Green
        }
        else {
            Write-Host "Could not copy JSON to clipboard, but the file was saved to $outPath" -ForegroundColor Yellow
        }
    }
    catch {
        Write-Host "`n$($_.Exception.Message)" -ForegroundColor Red
        Write-Host "If you need help: $discordUrl" -ForegroundColor Yellow
    }
}

Invoke-Main
Write-Host "`n"
