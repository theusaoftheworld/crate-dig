& {
  $ErrorActionPreference = "Stop"
  $url = "https://raw.githubusercontent.com/theusaoftheworld/crate-dig/main/crateDigLoader.js"

  if (-not (Get-Command spicetify -ErrorAction SilentlyContinue)) {
    Write-Host "Spicetify isn't installed. Get it at https://spicetify.app and run this again."
    return
  }

  $dir = Join-Path (Split-Path (spicetify -c)) "Extensions"
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $file = Join-Path $dir "crateDigLoader.js"
  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile "$file.tmp"
  Move-Item -Force "$file.tmp" $file

  spicetify config extensions crateDig.js- | Out-Null
  spicetify config extensions crateDigLoader.js
  spicetify apply
  if ($LASTEXITCODE -ne 0) {
    Write-Host "Spicetify couldn't apply the change. Read the message above."
    return
  }
  Write-Host "Crate Dig is installed."
}
