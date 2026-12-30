# One-time setup for the MMIS Connections helper on this PC.
# Creates a local certificate so the MMIS page can talk to the helper, then starts it.

$ErrorActionPreference = "Stop"
$HelperRoot = Join-Path $env:LOCALAPPDATA "MMIS\ConnectionsHelper"
$CertPath = Join-Path $HelperRoot "helper.pfx"
$CertPassword = "mmis-helper"
$SourceHelper = Join-Path $PSScriptRoot "ConnectionsHelper.ps1"
$InstalledHelper = Join-Path $HelperRoot "ConnectionsHelper.ps1"

New-Item -ItemType Directory -Force -Path $HelperRoot | Out-Null
Copy-Item -Force $SourceHelper $InstalledHelper

if (-not (Test-Path $CertPath)) {
    $cert = New-SelfSignedCertificate `
        -DnsName "localhost", "127.0.0.1" `
        -CertStoreLocation "Cert:\CurrentUser\My" `
        -FriendlyName "MMIS Connections Helper" `
        -NotAfter (Get-Date).AddYears(5) `
        -KeyExportPolicy Exportable
    $secure = ConvertTo-SecureString $CertPassword -AsPlainText -Force
    Export-PfxCertificate -Cert $cert -FilePath $CertPath -Password $secure | Out-Null
    $root = New-Object System.Security.Cryptography.X509Certificates.X509Store("Root", "CurrentUser")
    $root.Open("ReadWrite")
    $root.Add($cert)
    $root.Close()
}

$startup = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\Startup\MMIS Connections Helper.lnk"
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($startup)
$shortcut.TargetPath = "powershell.exe"
$shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$InstalledHelper`""
$shortcut.WorkingDirectory = $HelperRoot
$shortcut.Save()

Start-Process powershell.exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$InstalledHelper`"" -WorkingDirectory $HelperRoot
Write-Host "Connections helper is installed and running on this PC."
Write-Host "Open MMIS, then open Connections Manager from the apps button."
