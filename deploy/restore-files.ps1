# 恢复脚本：从 Git 历史取回被误删的文件，并写回仓库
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

# 需要恢复的文件：源提交 -> 仓库路径
$plan = @(
  @{ src = 'ed41c6749f85734a1cce5507007b15dae106734f'; path = 'posts/ccpc-2026-ls.md' },
  @{ src = 'ed41c6749f85734a1cce5507007b15dae106734f'; path = 'posts/icpc-2026-sy.md' },
  @{ src = 'ed41c6749f85734a1cce5507007b15dae106734f'; path = 'posts/post-20261217-1921.md' },
  @{ src = '9f144f8'; path = 'pages/profile.md' }
  # 只恢复个人主页时，把上面三行 posts/ 计划的注释掉即可
)

Write-Host '== 1. 取出历史版本内容 =='
$items = @()
foreach ($p in $plan) {
  try {
    $f = Invoke-Gh 'GET' ($apiRepo + '/contents/' + $p.path + '?ref=' + $p.src) $null
    $content = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(($f.content -replace '\s', '')))
    # 目标文件已存在时，覆盖必须带上当前 sha，否则 GitHub 返回 422
    $targetSha = $null
    try {
      $cur = Invoke-Gh 'GET' ($apiRepo + '/contents/' + $p.path + '?ref=main') $null
      $targetSha = $cur.sha
    } catch {}
    $items += @{ path = $p.path; content = $content; sha = $targetSha }
    $mode = '否'
    if ($targetSha) { $mode = '是' }
    Write-Host ('  已取出 ' + $p.path + '（' + $content.Length + ' 字符，来自 ' + $p.src.Substring(0,7) + '，覆盖模式=' + $mode + '）')
  } catch {
    Write-Host ('  取不到 ' + $p.path + '：' + $_.Exception.Message)
  }
}
if (-not $items) { throw '没有可恢复的内容' }

Write-Host ''
Write-Host '== 2. 写回仓库 =='
foreach ($it in $items) {
  try {
    $body = @{
      message = 'restore: ' + $it.path
      content = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($it.content))
      branch  = 'main'
    }
    if ($it.sha) { $body.sha = $it.sha }
    Invoke-Gh 'PUT' ($apiRepo + '/contents/' + $it.path) $body | Out-Null
    Write-Host ('  已恢复 ' + $it.path)
  } catch {
    Write-Host ('  恢复 ' + $it.path + ' 失败：' + $_.Exception.Message)
  }
}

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
  if ($run.event -ne 'push') { continue }
  Write-Host ('run #' + $run.run_number + ' status=' + $run.status + ' conclusion=' + $run.conclusion)
  if ($run.status -eq 'completed') { $conclusion = $run.conclusion; break }
}

Write-Host ''
Write-Host '== 4. 校验 =='
foreach ($p in @('posts/ccpc-2026-ls.md','posts/icpc-2026-sy.md','posts/post-20261217-1921.md','pages/profile.md')) {
  try {
    $f = Invoke-Gh 'GET' ($apiRepo + '/contents/' + $p + '?ref=main') $null
    Write-Host ('  OK  ' + $p + '  ' + $f.size + ' 字节')
  } catch {
    Write-Host ('  缺失 ' + $p)
  }
}

Write-Host ''
if ($conclusion -eq 'success') { Write-Host '构建发布成功' } else { Write-Host ('构建结论：' + $conclusion) }
Write-Host ('博客地址: https://' + $repo + '/')
