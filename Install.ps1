param(
    [string]$MinecraftDir = (Join-Path $env:APPDATA '.minecraft'),
    [string]$ChatId = '',
    [switch]$SkipBrowser
)
$ErrorActionPreference = 'Stop'
$base = $PSScriptRoot
if (!$PSBoundParameters.ContainsKey('MinecraftDir')) {
    $chosenDir = Read-Host "Minecraft instance folder (Enter = $MinecraftDir)"
    if ($chosenDir) { $MinecraftDir = $chosenDir.Trim('"') }
}
$node = (Get-Command node.exe -ErrorAction Stop).Source
$MinecraftDir = [IO.Path]::GetFullPath($MinecraftDir)
Write-Host "Minecraft instance: $MinecraftDir"
New-Item -ItemType Directory -Force (Join-Path $MinecraftDir 'mods'), (Join-Path $MinecraftDir 'config'), (Join-Path $base 'bridge/data') | Out-Null
$helperPath = Join-Path $base 'bridge/data/settings.json'
$modPath = Join-Path $MinecraftDir 'config/chatbridge.json'
$secret = [guid]::NewGuid().ToString()
$token = ''
if (Test-Path -LiteralPath $helperPath) {
    $previous = Get-Content -LiteralPath $helperPath -Raw | ConvertFrom-Json
    $secret = $previous.secret
    $token = $previous.telegramBotToken
    if (!$ChatId) { $ChatId = $previous.telegramChatId }
}
if (!$token) {
    Write-Host 'Create a bot in Telegram @BotFather using /newbot. Paste its token here (hidden).'
    $secure = Read-Host 'Bot token' -AsSecureString
    $token = [Net.NetworkCredential]::new('', $secure).Password
}
if (!$token -or $token -notmatch '^\d+:[A-Za-z0-9_-]+$') { throw 'Invalid bot token' }
try { $me = Invoke-RestMethod -Uri "https://api.telegram.org/bot$token/getMe" -TimeoutSec 30 }
catch { throw 'Telegram unreachable or token invalid. Enable Happ system/TUN mode, then run Install.ps1 again.' }
if (!$me.ok) { throw 'Telegram rejected the token' }
if (!$ChatId) {
    Write-Host "Open https://t.me/$($me.result.username) on YOUR Telegram account and send /start."
    Write-Host 'A one-time code will bind the destination to your chat, even if other users wrote to the bot.'
    $pair = 'mc-' + ([guid]::NewGuid().ToString('N').Substring(0, 10))
    Write-Host "Send this exact message to the bot: $pair"
    $null = Read-Host 'Press Enter after sending it'
    $updates = Invoke-RestMethod -Uri "https://api.telegram.org/bot$token/getUpdates" -TimeoutSec 30
    $matches = @($updates.result | Where-Object { $_.message.text -ceq $pair -and $_.message.chat.type -eq 'private' })
    if ($matches.Count -ne 1) { throw 'Pairing message not found. Run again, send the NEW code to the bot. If a webhook is set, remove it for this bot first.' }
    $ChatId = [string]$matches[0].message.chat.id
}
$test = @{chat_id=$ChatId; text='Мост Minecraft подключён. B = BeetleEve, S = Sandmann.'} | ConvertTo-Json -Compress
$testBytes = [Text.Encoding]::UTF8.GetBytes($test)
try { $sent = Invoke-RestMethod -Uri "https://api.telegram.org/bot$token/sendMessage" -Method Post -ContentType 'application/json; charset=utf-8' -Body $testBytes -TimeoutSec 30 }
catch { throw 'Cannot send to the selected chat. Check chat ID and send /start to the bot.' }
if (!$sent.ok) { throw 'Telegram test failed' }
$settings = @{secret=$secret; port=28761; telegramBotToken=$token; telegramChatId=$ChatId; proxyServer=''; telemostInputSelector=''}
if (Test-Path -LiteralPath $helperPath) {
    $settings.proxyServer = $previous.proxyServer
    $settings.telemostInputSelector = $previous.telemostInputSelector
}
[IO.File]::WriteAllText($helperPath, ($settings | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
$extensionDir = Join-Path $base 'edge-extension'
if (!(Test-Path -LiteralPath (Join-Path $extensionDir 'manifest.json'))) { throw 'edge-extension folder is missing' }
$extensionConfig = 'self.CHATBRIDGE = ' + (@{endpoint='http://127.0.0.1:28761';secret=$secret} | ConvertTo-Json -Compress) + ';'
[IO.File]::WriteAllText((Join-Path $extensionDir 'config.js'), $extensionConfig, [Text.UTF8Encoding]::new($false))
$meeting = ''
if (Test-Path -LiteralPath $modPath) { $meeting = (Get-Content -LiteralPath $modPath -Raw | ConvertFrom-Json).telemostUrl }
$modConfig = @{endpoint='http://127.0.0.1:28761';secret=$secret;telemostUrl=$meeting;bridgeCommand=@($node,(Join-Path $base 'bridge/server.mjs'),$helperPath)}
[IO.File]::WriteAllText($modPath, ($modConfig | ConvertTo-Json -Depth 4), [Text.UTF8Encoding]::new($false))
$jar = Join-Path $base 'minecraft-chat-bridge-1.0.0.jar'
if (!(Test-Path -LiteralPath $jar)) { $jar = Join-Path $base 'build/libs/minecraft-chat-bridge-1.0.0.jar' }
if (!(Test-Path -LiteralPath $jar)) { throw 'Mod JAR missing. Run gradlew.bat build using JDK 25.' }
Copy-Item -LiteralPath $jar -Destination (Join-Path $MinecraftDir 'mods/minecraft-chat-bridge-1.0.0.jar') -Force
$api = Join-Path $MinecraftDir 'mods/fabric-api-0.161.1+26.2.jar'
if (!(Get-ChildItem (Join-Path $MinecraftDir 'mods') -Filter 'fabric-api-*.jar' | Where-Object Name -NotMatch 'sources')) {
    Invoke-WebRequest 'https://maven.fabricmc.net/net/fabricmc/fabric-api/fabric-api/0.161.1+26.2/fabric-api-0.161.1+26.2.jar' -OutFile $api
}
Write-Host 'Installed. Start Minecraft 26.2 with Fabric Loader >=0.19.3 and Java 25. In game: !тг, !статус, !стоп.'
Write-Host 'Keep this folder in place: the mod starts bridge/server.mjs from here automatically.'
Write-Host "For Telemost, load this unpacked Edge extension once: $extensionDir"
Write-Host 'Use your already open, authorized meeting tab. The meeting link is read from Minecraft chat.'
