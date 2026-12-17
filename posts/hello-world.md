---
title: 你好，世界
date: 2026-12-17
tags: [随笔, 指南]
summary: 这是博客的第一篇文章，介绍 Markdown 与 HTML 两种文章格式的用法。
---

## 欢迎

这是博客的第一篇文章。博客支持两种内容格式：

1. **Markdown**（`.md`）：构建时渲染成 HTML，带代码高亮和目录。
2. **HTML**（`.html`）：在隔离的沙盒 iframe 中渲染，可以放交互演示。

## Markdown 常用写法

### 代码

```js
function greet(name) {
  return '你好，' + name + '！';
}

console.log(greet('世界'));
```

### 引用与列表

> 写作是思考的整理。

- 列表项一
- 列表项二
  - 嵌套项

### 表格

| 格式 | 文件后缀 | 渲染方式 |
| --- | --- | --- |
| Markdown | `.md` | 构建时渲染 |
| HTML | `.html` | 沙盒 iframe |

### 链接与图片

[GitHub](https://github.com) 之类的外链直接写就行。

## 接下来

- 在控制面板里载入 RSA 私钥，发布新文章。
- 文章底部的评论区不需要登录，填个临时昵称就能留言。
