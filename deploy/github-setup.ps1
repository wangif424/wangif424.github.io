# GitHub 发布脚本（API 版）：不依赖 git 推送，直接用 GitHub API 把仓库内容上传为一次提交
# 依赖：当前会话里已设置环境变量 GITHUB_TOKEN（经典令牌，勾选 repo 与 workflow）
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not $env:GITHUB_TOKEN) { throw '缺少环境变量 GITHUB_TOKEN' }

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
    $msg = $_.Exception.Message
    $resp = $_.Exception.Response
    if ($resp) {
      $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
      $msg = $msg + ' | ' + $reader.ReadToEnd()
    }
    throw ('GitHub API 调用失败 (' + $method + ' ' + $path + '): ' + $msg)
  }
}

$me = Invoke-Gh 'GET' '/user' $null
$login = $me.login
$repo = $login + '.github.io'
Write-Host ('GitHub 用户: ' + $login)
Write-Host ('仓库: ' + $repo)

# 1. 确认站点地址（只替换这两项，不加 BOM）
$cfgPath = Join-Path $root 'site.config.json'
$raw = Get-Content -Raw -Encoding UTF8 $cfgPath
$raw = $raw -replace '"siteUrl":\s*"[^"]*"', ('"siteUrl": "https://' + $repo + '"')
$raw = $raw -replace '"apiBase":\s*"[^"]*"', '"apiBase": "https://8.210.112.191"'
[System.IO.File]::WriteAllText($cfgPath, $raw, (New-Object System.Text.UTF8Encoding($false)))

# 2. 本地提交（保留本地仓库记录，方便以后用 git 推送）
if (-not (Test-Path (Join-Path $root '.git'))) { git init -b main | Out-Null }
git config user.name $login
git config user.email ($login + '@users.noreply.github.com')
git add -A
git commit -m 'chore: 初始化博客' | Out-Null
$remote = 'https://github.com/' + $login + '/' + $repo + '.git'
git remote remove origin | Out-Null
git remote add origin $remote

# 3. 创建仓库（已存在则跳过）
try {
  Invoke-Gh 'POST' '/user/repos' @{ name = $repo; description = '个人博客'; private = $false; auto_init = $false } | Out-Null
  Write-Host '仓库已创建'
} catch {
  if ($_.Exception.Message -match 'already exists|422') { Write-Host '仓库已存在' } else { throw }
}

# 4. 判断远程仓库状态：空仓库先用 Contents API 建首个提交（Git Data API 对空仓库返回 409）；
#    非空仓库按文件特征确认是不是本博客，是则追加提交，否则不动（不看提交信息，因为控制面板发文章也会产生提交）
$parent = $null
$bootstrapped = $false
$empty = $false
try {
  $latest = Invoke-Gh 'GET' ('/repos/' + $login + '/' + $repo + '/commits/main') $null
  $parent = $latest.sha
  $baseTree = $latest.commit.tree.sha
} catch {
  if ($_.Exception.Message -match 'empty|409|404|not found') { $empty = $true } else { throw }
}

if ($empty) {
  Write-Host '远程仓库为空，先用 Contents API 创建首个提交'
  $readme = '# ' + $repo + "`n`n个人博客，由 GitHub Actions 构建并发布到 GitHub Pages。`n"
  $init = Invoke-Gh 'PUT' ('/repos/' + $login + '/' + $repo + '/contents/README.md') @{
    message = 'chore: 初始化仓库'
    content = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($readme))
    branch  = 'main'
  }
  $parent = $init.commit.sha
  $bootstrapped = $true
  Write-Host ('仓库已初始化: ' + $parent)
} else {
  $missing = @()
  foreach ($probe in @('site.config.json', 'scripts/build.mjs', '.github/workflows/deploy.yml')) {
    try {
      Invoke-Gh 'GET' ('/repos/' + $login + '/' + $repo + '/contents/' + $probe + '?ref=main') $null | Out-Null
    } catch {
      $missing += $probe
    }
  }
  if ($missing.Count -gt 0) {
    Write-Host ''
    Write-Host ('远程仓库里没有本博客的这些文件：' + ($missing -join '、'))
    Write-Host '它看起来不是本脚本上传的站点。为了不覆盖你已有的内容，脚本到此停止，没有上传。'
    exit 1
  }
  Write-Host '远程仓库是本博客的内容，将在其上追加一次提交'
}

# 5. 逐个文件创建 blob
$files = git ls-files
if (-not $files) { throw '没有可上传的文件' }
$tree = @()
$i = 0
foreach ($f in $files) {
  $i++
  $full = Join-Path $root $f
  $bytes = [System.IO.File]::ReadAllBytes($full)
  $blob = Invoke-Gh 'POST' ('/repos/' + $login + '/' + $repo + '/git/blobs') @{ content = [Convert]::ToBase64String($bytes); encoding = 'base64' }
  $tree += @{ path = ($f -replace '\\', '/'); mode = '100644'; type = 'blob'; sha = $blob.sha }
  if ($i % 5 -eq 0 -or $i -eq $files.Count) { Write-Host ('已上传 ' + $i + ' / ' + $files.Count + ' 个文件') }
}

# 6. 生成 tree、commit 并更新 main 分支
# 必须带 base_tree：以当前远程提交为基底做增量修改，否则不在本地索引里的文件（控制面板上传的文章、个人主页）会被整体删除
$treeBody = @{ tree = $tree }
if ($baseTree) { $treeBody.base_tree = $baseTree }
$newTree = Invoke-Gh 'POST' ('/repos/' + $login + '/' + $repo + '/git/trees') $treeBody
if (-not $parent) { throw '没有拿到父提交，无法追加提交' }
$message = 'chore: 同步博客'
if ($bootstrapped) { $message = 'chore: 初始化博客' }
$commit = Invoke-Gh 'POST' ('/repos/' + $login + '/' + $repo + '/git/commits') @{ message = $message; tree = $newTree.sha; parents = @($parent) }
Invoke-Gh 'PATCH' ('/repos/' + $login + '/' + $repo + '/git/refs/heads/main') @{ sha = $commit.sha; force = $false } | Out-Null
Write-Host ('已推送提交: ' + $commit.sha)

# 7. 启用 GitHub Pages（来源：GitHub Actions）
try {
  Invoke-Gh 'POST' ('/repos/' + $login + '/' + $repo + '/pages') @{ build_type = 'workflow' } | Out-Null
  Write-Host 'GitHub Pages 已启用（来源：GitHub Actions）'
} catch {
  Write-Host '自动启用 Pages 失败。请手动到仓库 Settings -> Pages，把 Build and deployment 的 Source 选为 GitHub Actions'
}

# 8. 生成后端配置（稍后上传到服务器）
$envPath = Join-Path $root 'deploy\server.env'
$salt = 'change-me'
if (Test-Path $envPath) {
  $m = Select-String -Path $envPath -Pattern '^IP_SALT=(.*)$'
  if ($m) { $salt = $m.Matches[0].Groups[1].Value }
}
$lines = @(
  'HOST=127.0.0.1',
  'PORT=8787',
  'TRUST_PROXY=true',
  ('ALLOWED_ORIGINS=https://' + $repo),
  ('IP_SALT=' + $salt),
  'RSA_PUBLIC_KEY_FILE=/opt/blog-api/public.pem',
  ('GITHUB_TOKEN=' + $env:GITHUB_TOKEN),
  ('GITHUB_OWNER=' + $login),
  ('GITHUB_REPO=' + $repo),
  'GITHUB_BRANCH=main',
  'POSTS_DIR=posts',
  'COMMENT_COOLDOWN_SECONDS=30',
  'COMMENT_MAX_PER_WINDOW=5',
  'COMMENT_WINDOW_SECONDS=600',
  'COMMENT_MAX_LENGTH=500',
  'COMMENT_NAME_MAX_LENGTH=20'
)
[System.IO.File]::WriteAllText($envPath, ($lines -join "`n") + "`n", (New-Object System.Text.UTF8Encoding($false)))

Write-Host ''
Write-Host ('仓库地址: https://github.com/' + $login + '/' + $repo)
Write-Host ('博客地址: https://' + $repo + '/')
Write-Host '后端配置已写入 deploy/server.env（已加入 .gitignore）'
Write-Host 'GitHub Actions 会在一两分钟内完成构建和发布'
