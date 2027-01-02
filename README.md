<div align="center">
  <img src="docs/assets/logo.png" width="128" alt="小芽日记 Logo" />
  <h1>小芽日记 · Sprout</h1>
  <p><strong>把宝宝长大的每一厘米，记成一本安静的小日记。</strong></p>

  <p>
    <a href="https://xiaoya.openz.top/"><img src="https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E4%BD%93%E9%AA%8C-xiaoya.openz.top-2f6b55?style=for-the-badge" alt="在线体验：xiaoya.openz.top"></a>
    <a href="#特性"><img src="https://img.shields.io/badge/%E7%AB%AF%E5%88%B0%E7%AB%AF%E5%8A%A0%E5%AF%86-%E5%AE%B6%E5%BA%AD%E5%90%8C%E6%AD%A5-c2604a?style=for-the-badge" alt="端到端加密"></a>
    <a href="#特性"><img src="https://img.shields.io/badge/%E4%BA%91%E7%AB%AF%E5%A4%87%E4%BB%BD-%E6%8D%A2%E6%9C%BA%E5%8F%AF%E6%81%A2%E5%A4%8D-5c7a5c?style=for-the-badge" alt="云端备份"></a>
    <a href="#特性"><img src="https://img.shields.io/badge/PWA-%E6%97%A0%E9%9C%80%E4%B8%8B%E8%BD%BD%20%C2%B7%20%E7%A6%BB%E7%BA%BF%E5%8F%AF%E7%94%A8-b07d2b?style=for-the-badge" alt="PWA 应用，无需下载"></a>
  </p>

  <p>
    <a href="https://xiaoya.openz.top/"><strong>🌱 立即使用：https://xiaoya.openz.top/</strong></a>
  </p>
</div>

**小芽日记** 是一个给宝宝记录身高、体重、头围的小工具。打开网页就能用，也能像 App 一样装到手机桌面；对照国家卫生行业标准 **WS/T 423—2022**，每条记录都会告诉你在同龄小朋友里的位置。记录默认只保存在本机，也可以邀请家人一起用。

## 特性

- **🔐 端到端加密** — 家庭同步时，数据先在手机本机加密再上传，服务器只保存密文，看不到宝宝名字和任何测量数值。家人用 6 位配对码加入，10 分钟内有效、只能用一次。
- **☁️ 云端备份与同步** — 创建家庭后，全部宝宝档案会自动加密同步到云端，换手机输入配对码就能把档案找回来；也可以随时导出 JSON 备份文件，或从备份恢复。
- **📱 PWA 应用，无需下载** — 不用去应用商店，浏览器打开就能记。添加到主屏幕后和原生 App 一样全屏使用，断网也能打开和记录。
- **🎙️ 离线语音记一笔** — 进入应用后自动下载约 40 MB 的离线语音包，下载好之后长按底部「记一笔」就能说话记录：手绘气泡实时显示识别出的内容，自动解析并填入身高、体重、头围，日期默认今天。语音模型和识别全部在手机本机完成，断网也能用。
- **📈 权威百分位** — 内置 WS/T 423—2022 官方 7 条百分位线（P3–P97），自动给出百分位、位置判断和白话释义；支持多宝宝档案，左右滑动切换指标，删除记录可撤销。

## 手机截图

<table>
<tr>
<td align="center" width="25%">
  <img src="docs/assets/home-height.png" width="176" alt="小芽日记首页：身高曲线、百分位印章与参考曲线">
  <br><sub><strong>成长曲线</strong><br>百分位与 7 条官方参考线</sub>
</td>
<td align="center" width="25%">
  <img src="docs/assets/record-sheet.png" width="176" alt="记一笔底部抽屉：填写身高、体重，提示上次测量值">
  <br><sub><strong>记一笔</strong><br>只填量了的项目，提示上次测量</sub>
</td>
<td align="center" width="25%">
  <img src="docs/assets/family-sync.png" width="176" alt="家庭同步面板：端到端加密，2 台设备，6 位配对码邀请家人">
  <br><sub><strong>家庭同步</strong><br>端到端加密，配对码邀请家人</sub>
</td>
<td align="center" width="25%">
  <img src="docs/assets/settings-bottom.png" width="176" alt="数据与备份：导出 JSON 备份、从备份恢复、清除本地缓存">
  <br><sub><strong>备份与恢复</strong><br>JSON 备份导出与恢复</sub>
</td>
</tr>
</table>

## 在线体验

直接打开 **[https://xiaoya.openz.top/](https://xiaoya.openz.top/)**，在浏览器菜单里选择「添加到主屏幕」就可以像 App 一样使用。

开发、部署与实现细节见 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。

<div align="center">
  <sub>如果它也陪着你的小芽长大，欢迎去 <a href="https://github.com/blankPen/sprout">GitHub</a> 点一颗 ⭐</sub>
</div>
