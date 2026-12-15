# 如何手动构建新版本并推送更新

写给自己看的。

## 构建 APK 文件

除了经典操作之外，在本机进行构建的时候需要指定JDK位置。而且一般来说还需要外置Gradle。

``` bash
npm ci
npx expo prebuild --platform android
cd android
set JAVA_HOME=C:\Users\songy\Documents\jdk-17.0.21.1+2
set ANDROID_HOME=C:\Users\songy\Android\Sdk
..\gradle-9.4.1\bin\gradle.bat assembleRelease --no-daemon
```

产物为 `android/app/build/outputs/apk/release/app-release.apk`。

服务器同步需要记录构建的 APK 文件的以字节计算的大小和 SHA256 哈希值，可以在构建成功后运行下面的代码来获取：

``` bash
dir .\app\build\outputs\apk\release\app-release.apk
certutil -hashfile .\app\build\outputs\apk\release\app-release.apk SHA256
```

## 将更新同步到服务器

APK文件在服务器端的存储位置是`/srv/app`，可以直接通过远程控制台将文件上传到这里。

`\latest\`的配置是在`/etc/systemd/system/xjtu-schedule-server.service.d/update.conf`里面，按照实际情形更新其中信息即可。
更新完了之后还需要重新启动一下服务：

``` bash
systemctl daemon-reload
systemctl restart xjtu-schedule-server
```

可以顺手检查一下服务是否启动成功。

``` bash
systemctl status xjtu-schedule-server --no-pager
```

