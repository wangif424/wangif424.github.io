# 上传站点文件到 GitHub 仓库并触发 Pages 构建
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

$script:lastStatus = 0
function Invoke-Gh($method, $path, $body) {
  $params = @{ Uri = ('https://api.github.com' + $path); Headers = $headers; Method = $method; ErrorAction = 'Stop' }
  if ($null -ne $body) {
    $params.Body = ($body | ConvertTo-Json -Depth 10)
    $params.ContentType = 'application/json'
  }
  try {
    $script:lastStatus = 0
    return Invoke-RestMethod @params
  } catch {
    $script:lastStatus = 0
    try { $script:lastStatus = [int]$_.Exception.Response.StatusCode } catch {}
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

Write-Host '== 1. 确认远程仓库是本博客 =='
$missing = @()
foreach ($probe in @('site.config.json', 'scripts/build.mjs', '.github/workflows/deploy.yml')) {
  try {
    Invoke-Gh 'GET' ($apiRepo + '/contents/' + $probe + '?ref=main') $null | Out-Null
  } catch {
    if ($script:lastStatus -eq 404) {
      $missing += $probe
    } else {
      Write-Host ''
      Write-Host ('检查 ' + $probe + ' 时出错（HTTP ' + $script:lastStatus + '）：')
      Write-Host ('  ' + $_.Exception.Message)
      Write-Host ''
      if ($script:lastStatus -eq 401) {
        Write-Host '令牌无效或已过期。请在私密输入框重新填一个有效的 GitHub 令牌（勾选 repo 与 workflow）。'
      } else {
        Write-Host '请检查网络连接后重试。'
      }
      exit 1
    }
  }
}
if ($missing.Count -gt 0) {
  Write-Host ('远程仓库里没有本博客的这些文件：' + ($missing -join '、'))
  Write-Host '为了不覆盖已有内容，脚本到此停止。'
  exit 1
}
Write-Host '远程仓库确认是本博客，继续上传。'
$latest = Invoke-Gh 'GET' ($apiRepo + '/commits/main') $null
$parent = $latest.sha
Write-Host ('当前远程 tree: ' + $latest.commit.tree.sha)
Write-Host ('当前远程提交: ' + $parent)

Write-Host ''
Write-Host '== 2. 上传文件 =='
# pages/profile.md 已从 git 索引移除（见 .gitignore），完全由控制面板管理，同步时不会涉及
$files = git ls-files
if (-not $files) { throw '没有可上传的文件' }
$tree = @()
$i = 0
foreach ($f in $files) {
  $i++
  $full = Join-Path $root $f
  $bytes = [System.IO.File]::ReadAllBytes($full)
  $blob = Invoke-Gh 'POST' ($apiRepo + '/git/blobs') @{ content = [Convert]::ToBase64String($bytes); encoding = 'base64' }
  $tree += @{ path = ($f -replace '\\', '/'); mode = '100644'; type = 'blob'; sha = $blob.sha }
  if ($i % 5 -eq 0 -or $i -eq $files.Count) { Write-Host ('已上传 ' + $i + ' / ' + $files.Count + ' 个文件') }
}

# 必须带 base_tree：以当前远程提交为基底做增量修改，否则不在本地索引里的文件（如控制面板上传的文章）会被整体删除
$baseTree = $latest.commit.tree.sha
$newTree = Invoke-Gh 'POST' ($apiRepo + '/git/trees') @{ base_tree = $baseTree; tree = $tree }
$commit = Invoke-Gh 'POST' ($apiRepo + '/git/commits') @{ message = 'chore: 同步博客'; tree = $newTree.sha; parents = @($parent) }
Invoke-Gh 'PATCH' ($apiRepo + '/git/refs/heads/main') @{ sha = $commit.sha; force = $false } | Out-Null
Write-Host ('已推送提交: ' + $commit.sha)

Write-Host ''
Write-Host '== 3. 等待构建 =='
$conclusion = ''
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 10
  try {
    $r = Invoke-Gh 'GET' ($apiRepo + '/actions/workflows/deploy.yml/runs?per_page=1') $null
  } catch { continue }
  if (-not $r.workflow_runs) { continue }
  $run = $r.workflow_runs[0]
  if ($run.head_sha -ne $commit.sha) { continue }
  Write-Host ('run #' + $run.run_number + ' status=' + $run.status + ' conclusion=' + $run.conclusion)
  if ($run.status -eq 'completed') { $conclusion = $run.conclusion; break }
}

Write-Host ''
if ($conclusion -eq 'success') {
  Write-Host '构建发布成功'
  Write-Host ('个人主页: https://' + $repo + '/profile/')
  Write-Host ('博客地址: https://' + $repo + '/')
} else {
  Write-Host ('构建未成功（' + $conclusion + '），查看 https://github.com/' + $login + '/' + $repo + '/actions')
}
