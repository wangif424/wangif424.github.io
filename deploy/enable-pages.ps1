# 收尾脚本：把 GitHub Pages 的来源切换为 GitHub Actions，并触发一次构建发布
# 依赖：环境变量 GITHUB_TOKEN（经典令牌，勾选 repo 与 workflow）
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not $env:GITHUB_TOKEN) { throw '缺少环境变量 GITHUB_TOKEN' }

$login = 'wangif424'
$repo = 'wangif424.github.io'
$apiRepo = '/repos/' + $login + '/' + $repo
$headers = @{
  Authorization = 'Bearer ' + $env:GITHUB_TOKEN
  Accept = 'application/vnd.github+json'
  'X-GitHub-Api-Version' = '2022-11-28'
  'User-Agent' = 'personal-blog-setup'
}

function Invoke-Gh($method, $path, $body) {
  $params = @{ Uri = ('https://api.github.com' + $path); Headers = $headers; Method = $method; ErrorAction = 'Stop' }
  if ($null -ne $body) {
    $params.Body = ($body | ConvertTo-Json -Depth 10)
    $params.ContentType = 'application/json'
  }
  try {
    return Invoke-RestMethod @params
  } catch {
    $status = ''
    $detail = $_.Exception.Message
    $resp = $_.Exception.Response
    if ($resp) {
      try { $status = ' HTTP ' + [int]$resp.StatusCode } catch {}
      try {
        $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
        $detail = $reader.ReadToEnd()
      } catch {}
    }
    throw ('GitHub API 调用失败 (' + $method + ' ' + $path + ')' + $status + ': ' + $detail)
  }
}

Write-Host '== 1. 把 Pages 来源设为 GitHub Actions =='
$ok = $false
try {
  $site = Invoke-Gh 'POST' ($apiRepo + '/pages') @{ build_type = 'workflow' }
  Write-Host ('Pages 已启用（GitHub Actions 来源）: ' + $site.html_url)
  $ok = $true
} catch {
  if ($_.Exception.Message -match 'HTTP 409|already') {
    Write-Host 'Pages 已经存在，改为切换来源'
    try {
      Invoke-Gh 'PUT' ($apiRepo + '/pages') @{ build_type = 'workflow' } | Out-Null
      Write-Host '来源已切换为 GitHub Actions'
      $ok = $true
    } catch {
      Write-Host ('切换失败: ' + $_.Exception.Message)
    }
  } else {
    Write-Host ('启用失败: ' + $_.Exception.Message)
  }
}

if (-not $ok) {
  Write-Host ''
  Write-Host '需要手动处理：打开 https://github.com/' + $login + '/' + $repo + '/settings/pages'
  Write-Host '把 Build and deployment 的 Source 选成 GitHub Actions，保存后重新运行本脚本'
  exit 1
}

Write-Host ''
Write-Host '== 2. 当前 Pages 状态 =='
try {
  $site = Invoke-Gh 'GET' ($apiRepo + '/pages') $null
  Write-Host ('build_type=' + $site.build_type + ' status=' + $site.status + ' url=' + $site.html_url)
} catch {
  Write-Host ('读取失败: ' + $_.Exception.Message)
}

Write-Host ''
Write-Host '== 3. 触发构建并等待结果 =='
$before = $null
try {
  $r = Invoke-Gh 'GET' ($apiRepo + '/actions/workflows/deploy.yml/runs?per_page=1') $null
  if ($r.workflow_runs) { $before = $r.workflow_runs[0].id }
} catch {}

try {
  Invoke-Gh 'POST' ($apiRepo + '/actions/workflows/deploy.yml/dispatches') @{ ref = 'main' } | Out-Null
  Write-Host '已触发构建'
} catch {
  Write-Host ('触发失败: ' + $_.Exception.Message)
  exit 1
}

$conclusion = ''
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 10
  try {
    $r = Invoke-Gh 'GET' ($apiRepo + '/actions/workflows/deploy.yml/runs?per_page=1') $null
  } catch {
    Write-Host ('查询构建状态失败: ' + $_.Exception.Message)
    continue
  }
  if (-not $r.workflow_runs) { continue }
  $run = $r.workflow_runs[0]
  if ($run.id -eq $before) { continue }
  Write-Host ('run #' + $run.run_number + ' status=' + $run.status + ' conclusion=' + $run.conclusion)
  if ($run.status -eq 'completed') { $conclusion = $run.conclusion; break }
}

Write-Host ''
if ($conclusion -eq 'success') {
  Write-Host '构建发布成功'
} elseif ($conclusion) {
  Write-Host ('构建结束但结论是: ' + $conclusion)
  Write-Host ('查看日志: https://github.com/' + $login + '/' + $repo + '/actions')
} else {
  Write-Host '还没等到构建结束，稍后到 Actions 页面查看'
}
Write-Host ('博客地址: https://' + $repo + '/')
