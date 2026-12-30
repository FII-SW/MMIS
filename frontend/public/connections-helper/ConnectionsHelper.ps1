# One-time local helper for MMIS Connections Manager.
# Keeps SSH tunnels on this PC. The MMIS page only shows status and sends Connect / Disconnect.
# Listens on 127.0.0.1 only.

param(
    [int]$Port = 18765
)

$ErrorActionPreference = "Stop"
$HelperRoot = Join-Path $env:LOCALAPPDATA "MMIS\ConnectionsHelper"
$CertPath = Join-Path $HelperRoot "helper.pfx"
$CertPassword = "mmis-helper"
$SshPath = "C:\Windows\System32\OpenSSH\ssh.exe"
$AllowedOrigins = @(
    "https://10.20.233.72",
    "http://10.20.233.72",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173"
)

New-Item -ItemType Directory -Force -Path $HelperRoot | Out-Null

$script:Tunnels = @{}

function Test-SafeHost([string]$Value) {
    return $Value -match '^[A-Za-z0-9._:-]+$'
}

function Test-SafeUser([string]$Value) {
    return $Value -match '^[A-Za-z0-9._-]+$'
}

function Get-FreePort {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    $listener.Start()
    $free = ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
    $listener.Stop()
    return $free
}

function Test-OpenTest([int]$LocalPort) {
    try {
        $request = [System.Net.HttpWebRequest]::Create("http://127.0.0.1:$LocalPort/open_test")
        $request.Timeout = 4000
        $request.Method = "GET"
        $response = $request.GetResponse()
        $ok = [int]$response.StatusCode -ge 200 -and [int]$response.StatusCode -lt 300
        $response.Close()
        return $ok
    } catch {
        return $false
    }
}

function Test-Jump([string]$JumpHost) {
    if (-not (Test-SafeHost $JumpHost)) { return $false }
    try {
        $client = [System.Net.Sockets.TcpClient]::new()
        $async = $client.BeginConnect($JumpHost, 22, $null, $null)
        $ok = $async.AsyncWaitHandle.WaitOne(1500)
        if ($ok) { $client.EndConnect($async) }
        $client.Close()
        return $ok
    } catch {
        return $false
    }
}

function Get-TunnelStatus($Tunnel) {
    $alive = $Tunnel.Process -and -not $Tunnel.Process.HasExited
    if (-not $alive) {
        return @{
            id = $Tunnel.Id
            status = "offline"
            local_port = $null
            remote_port = $Tunnel.RemotePort
        }
    }
    $serviceUp = Test-OpenTest $Tunnel.LocalPort
    $status = if ($serviceUp) { "connected" } elseif ($Tunnel.HasConnectedOnce) { "service_down" } else { "connecting" }
    if ($serviceUp) { $Tunnel.HasConnectedOnce = $true }
    if ($status -eq "connecting" -and ((Get-Date) - $Tunnel.Started).TotalSeconds -gt 30) {
        Stop-Tunnel $Tunnel.Id
        return @{
            id = $Tunnel.Id
            status = "offline"
            local_port = $null
            remote_port = $Tunnel.RemotePort
            error = "Connection timeout. Check that the port is available on the target server."
        }
    }
    return @{
        id = $Tunnel.Id
        status = $status
        local_port = $Tunnel.LocalPort
        remote_port = $Tunnel.RemotePort
    }
}

function Stop-Tunnel([string]$Id) {
    $tunnel = $script:Tunnels[$Id]
    if (-not $tunnel) { return }
    if ($tunnel.Process -and -not $tunnel.Process.HasExited) {
        try { $tunnel.Process.Kill() } catch {}
        try { $tunnel.Process.Dispose() } catch {}
    }
    $script:Tunnels.Remove($Id)
}

function Start-Tunnel($Body) {
    $id = [string]$Body.id
    $hostName = [string]$Body.host
    $user = [string]$Body.user
    $jump = [string]$Body.jump
    $remotePort = [int]$Body.port
    if (-not $id -or -not (Test-SafeHost $hostName) -or -not (Test-SafeUser $user) -or -not (Test-SafeHost $jump)) {
        throw "Connect needs a server address, user, and jump server."
    }
    if ($remotePort -lt 1 -or $remotePort -gt 65535) {
        throw "Port must be between 1 and 65535."
    }
    if (-not (Test-Path $SshPath)) {
        throw "OpenSSH is not installed on this PC."
    }
    if ($script:Tunnels.ContainsKey($id)) {
        $current = Get-TunnelStatus $script:Tunnels[$id]
        if ($current.status -ne "offline") { return $current }
        Stop-Tunnel $id
    }
    $localPort = Get-FreePort
    $sshArgs = @(
        "-N",
        "-o", "ExitOnForwardFailure=yes",
        "-J", "jumpserver@$jump",
        "-L", "${localPort}:localhost:${remotePort}",
        "$user@$hostName"
    )
    $process = Start-Process -FilePath $SshPath -ArgumentList $sshArgs -WindowStyle Hidden -PassThru
    $script:Tunnels[$id] = @{
        Id = $id
        Process = $process
        LocalPort = $localPort
        RemotePort = $remotePort
        Started = Get-Date
        HasConnectedOnce = $false
    }
    return Get-TunnelStatus $script:Tunnels[$id]
}

function Read-HttpRequest($Stream) {
    $reader = New-Object System.IO.StreamReader($Stream, [System.Text.Encoding]::UTF8, $false, 1024, $true)
    $requestLine = $reader.ReadLine()
    if (-not $requestLine) { return $null }
    $headers = @{}
    while ($true) {
        $line = $reader.ReadLine()
        if ($null -eq $line -or $line -eq "") { break }
        $parts = $line.Split(":", 2)
        if ($parts.Count -eq 2) { $headers[$parts[0].Trim().ToLower()] = $parts[1].Trim() }
    }
    $body = ""
    $length = 0
    if ($headers.ContainsKey("content-length")) { $length = [int]$headers["content-length"] }
    if ($length -gt 0) {
        $buffer = New-Object char[] $length
        $read = 0
        while ($read -lt $length) {
            $n = $reader.Read($buffer, $read, $length - $read)
            if ($n -le 0) { break }
            $read += $n
        }
        $body = -join $buffer[0..($read - 1)]
    }
    $bits = $requestLine.Split(" ")
    return @{
        Method = $bits[0]
        Path = $bits[1]
        Headers = $headers
        Body = $body
    }
}

function Write-HttpResponse($Stream, [int]$Status, $Payload, [string]$Origin) {
    $json = if ($null -eq $Payload) { "" } else { ($Payload | ConvertTo-Json -Compress -Depth 6) }
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $reason = switch ($Status) {
        200 { "OK" }
        204 { "No Content" }
        400 { "Bad Request" }
        403 { "Forbidden" }
        404 { "Not Found" }
        default { "Error" }
    }
    $allowOrigin = if ($Origin -and ($AllowedOrigins -contains $Origin)) { $Origin } else { $AllowedOrigins[0] }
    $header = @(
        "HTTP/1.1 $Status $reason",
        "Content-Type: application/json; charset=utf-8",
        "Content-Length: $($bytes.Length)",
        "Access-Control-Allow-Origin: $allowOrigin",
        "Access-Control-Allow-Methods: GET, POST, OPTIONS",
        "Access-Control-Allow-Headers: Content-Type, X-MMIS-Helper",
        "Access-Control-Allow-Private-Network: true",
        "Vary: Origin",
        "Connection: close",
        "",
        ""
    ) -join "`r`n"
    $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($header)
    $Stream.Write($headerBytes, 0, $headerBytes.Length)
    if ($bytes.Length -gt 0) { $Stream.Write($bytes, 0, $bytes.Length) }
    $Stream.Flush()
}

function Handle-Request($Request) {
    $origin = $Request.Headers["origin"]
    if ($Request.Method -eq "OPTIONS") {
        return @{ Status = 204; Body = $null; Origin = $origin }
    }
    if ($origin -and ($AllowedOrigins -notcontains $origin)) {
        return @{ Status = 403; Body = @{ error = "This page cannot use the Connections helper." }; Origin = $origin }
    }
    $path = ($Request.Path -split "\?")[0]
    $query = @{}
    if ($Request.Path.Contains("?")) {
        foreach ($pair in ($Request.Path.Split("?")[1] -split "&")) {
            $kv = $pair.Split("=", 2)
            if ($kv.Count -eq 2) { $query[$kv[0]] = [uri]::UnescapeDataString($kv[1]) }
        }
    }
    try {
        if ($Request.Method -eq "GET" -and $path -eq "/health") {
            return @{ Status = 200; Body = @{ ok = $true; version = "1.0"; ssh = (Test-Path $SshPath) }; Origin = $origin }
        }
        if ($Request.Method -eq "GET" -and $path -eq "/jump") {
            $hostName = [string]$query["host"]
            return @{ Status = 200; Body = @{ host = $hostName; reachable = (Test-Jump $hostName) }; Origin = $origin }
        }
        if ($Request.Method -eq "GET" -and $path -eq "/status") {
            $items = @()
            foreach ($id in @($script:Tunnels.Keys)) {
                $items += Get-TunnelStatus $script:Tunnels[$id]
            }
            return @{ Status = 200; Body = @{ tunnels = $items }; Origin = $origin }
        }
        if ($Request.Method -eq "POST" -and $path -eq "/connect") {
            $body = $Request.Body | ConvertFrom-Json
            return @{ Status = 200; Body = (Start-Tunnel $body); Origin = $origin }
        }
        if ($Request.Method -eq "POST" -and $path -eq "/disconnect") {
            $body = $Request.Body | ConvertFrom-Json
            Stop-Tunnel ([string]$body.id)
            return @{ Status = 200; Body = @{ ok = $true }; Origin = $origin }
        }
        if ($Request.Method -eq "POST" -and $path -eq "/disconnect-all") {
            foreach ($id in @($script:Tunnels.Keys)) { Stop-Tunnel $id }
            return @{ Status = 200; Body = @{ ok = $true }; Origin = $origin }
        }
        return @{ Status = 404; Body = @{ error = "Unknown helper request." }; Origin = $origin }
    } catch {
        return @{ Status = 400; Body = @{ error = $_.Exception.Message }; Origin = $origin }
    }
}

function Get-HelperCertificate {
    if (-not (Test-Path $CertPath)) { return $null }
    return [System.Security.Cryptography.X509Certificates.X509Certificate2]::new($CertPath, $CertPassword)
}

$certificate = Get-HelperCertificate
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
$listener.Start()
$mode = if ($certificate) { "https" } else { "http" }
Write-Host "MMIS Connections helper listening on ${mode}://127.0.0.1:$Port"
Write-Host "Leave this window open while you use Connections Manager."

try {
    while ($true) {
        $client = $listener.AcceptTcpClient()
        $stream = $null
        try {
            $raw = $client.GetStream()
            if ($certificate) {
                $ssl = [System.Net.Security.SslStream]::new($raw, $false)
                $ssl.AuthenticateAsServer($certificate, $false, [System.Security.Authentication.SslProtocols]::Tls12, $false)
                $stream = $ssl
            } else {
                $stream = $raw
            }
            $request = Read-HttpRequest $stream
            if ($request) {
                $result = Handle-Request $request
                Write-HttpResponse $stream $result.Status $result.Body $result.Origin
            }
        } catch {
            # A browser probe or a closed tab should not stop the helper.
        } finally {
            if ($stream) { $stream.Dispose() }
            $client.Close()
        }
    }
} finally {
    foreach ($id in @($script:Tunnels.Keys)) { Stop-Tunnel $id }
    $listener.Stop()
}
