# 西交日程小帮手 / XJTU Little Handy

一个面向西安交通大学学生的课表与校园生活小工具。
目前只有安卓版本。

大部分代码主要由 DeepSeek 和 DeepSeek Harness协助编写。

## 功能

没有做太多功能。

- **课表**：适配西交实际使用课表，适配夏令时/冬令时以及夏季小学期。
- **个人日程**：支持添加一次性、每天、每周、每月、每年重复的日程，以及为日程设定自定义颜色和备注。
- **考试**：标记为“考试”的事件可以显示在课表中。
- **提醒**：课程、个人日程和电费都可以单独设置提醒；使用系统通知和后台巡检，重新打开 App 时会自动续订未来提醒。
- **电费**：查看余额、预计耗尽日期和最近 8 次查询的趋势；余额低于阈值时提醒，并可直接打开学校缴费页面。
- **同步**：登录学校教务后抓取官方课表；本地修改和官方课表冲突时会提示选择“使用官方 / 保留我的”。
- **中英双语**：界面文案、日期和课程类型都做了中英文适配。
- **课表背景**：可以从相册选择图片作为课表背景。

## 技术栈

- React Native 0.88.1 + Expo SDK 58
- React Navigation、AsyncStorage、React Native WebView
- Android 原生 Kotlin：通知、提醒排程和后台巡检
- Node-RED + Cheerio：教务/电费抓取、课表解析、token 与加密 Cookie

## 环境

- Node.js 20 或更高版本
- npm 10 或更高版本
- Android 构建需要 JDK 17、Android SDK 37 和可用的 Android Build Tools
- CMake 3.31.6 以支持构建期间的长地址

## 构建 APK

``` bash
# 1. 安装依赖
npm ci

# 2. 用 Expo 生成 Android 原生工程
npx expo prebuild --platform android

# 3. 进入 android 目录构建 APK
cd android
./gradlew assembleRelease --no-daemon
```

如果 wrapper 下载 Gradle 超时，可手动下载 [腾讯镜像](https://mirrors.cloud.tencent.com/gradle/gradle-9.4.1-bin.zip) 并解压，改用这个外部的版本。

``` bash
# 以解压到根目录下，也就是与README.md同级为例
..\gradle-9.4.1\bin\gradle.bat assembleRelease --no-daemon
```
