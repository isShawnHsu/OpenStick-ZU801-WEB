# MSM8916 Manager（msm8916d）

> 把高通 8916（MSM8916）方案的 OpenStick 随身 Wi-Fi，变成一台可以本地管理的 4G 路由器。

MSM8916 Manager 是一个运行在 **OpenStick Debian** 上的轻量级 Web 管理后台，面向所有使用
**高通 8916（MSM8916 / MSM8936 同族）** 芯片的 4G 随身 Wi-Fi（如 UZ801 这类设备），用来替代
各家厂商自带的网页界面。它直接调用设备上的 NetworkManager、ModemManager、hostapd、dnsmasq、
iw、nftables、iptables 和 systemd，提供蜂窝网络、APN、短信、Wi-Fi 热点、网络共享、客户端
管理、局域网、流量统计、VPN 和系统运维等一整套功能。

- **本地优先**：不依赖厂商云服务，管理页面、配置和流量记录全部留在设备本地
- **单文件部署**：Go 静态二进制，前端全部内嵌，不需要 Node.js、数据库或额外 Web 服务
- **低资源占用**：适合 512 MB 内存级别的高通 8916 设备
- **移动端优先**：默认中文界面，支持中/英切换，手机浏览器可直接操作
- **两种网络共享**：
  - **WiFi → USB**：没插卡 / 没开流量时，设备连上游 Wi-Fi，通过 USB 口给电脑供网
  - **USB → WiFi**：电脑把网络共享给设备，设备再发射热点，让手机等无线设备上网
- **可选 v2ray 客户端**：粘贴分享链接即用，支持透明代理（设备与热点 / USB 客户端免设置）、
  健康看门狗与证书自动补全

> 本项目只提供管理程序，**不是刷机固件**。使用前设备需要已经刷好 OpenStick Debian，
> 并且可以通过 SSH 登录。

---

## 目录

- [它适合用来做什么](#它适合用来做什么)
- [功能一览](#功能一览)
- [快速开始](#快速开始)
- [部署详解](#部署详解)
- [使用指南](#使用指南)
- [重要注意事项](#重要注意事项)
- [配置与状态文件](#配置与状态文件)
- [安全建议](#安全建议)
- [常见问题](#常见问题)
- [开发与构建](#开发与构建)
- [HTTP API](#http-api)
- [目录结构](#目录结构)
- [反馈与贡献](#反馈与贡献)
- [使用许可与免责声明](#使用许可与免责声明)

---

## 它适合用来做什么

典型使用场景：

- **替代官方后台**：官方界面功能有限或已经不可用，希望统一在本地管理设备
- **随身 Wi-Fi / 备用网络**：插卡当 4G 路由器，查看信号、流量、短信和在线设备
- **家庭或办公室备用线路**：主网络故障时用蜂窝数据临时顶替
- **无卡也能用**：
  - 家里有路由器时，设备连上游 Wi-Fi，通过 USB 口给电脑供网（WiFi → USB）
  - 电脑有网时，把网络共享给设备，设备发热点给手机用（USB → WiFi）
- **流量管理**：按月统计流量、保留 36 个月历史、设置配额超限断网，避免超量
- **远程设备维护**：配合 frp 等内网穿透工具（内置 FRPC 管理页），远程查看设备状态和日志

适合的人群：

| 适合 | 不适合 |
| --- | --- |
| 已经刷好 OpenStick Debian 的高通 8916 设备用户 | 仍在使用官方 Android / 厂商固件的设备 |
| 希望数据留在本地、不要云账号的人 | 需要厂商云管理、远程定位等官方服务的人 |
| 需要短信、APN、热点、网络共享等完整功能的用户 | 期待开箱即用的成品固件、不想接触 Linux 的用户 |
| 愿意通过 SSH 安装和排查问题的用户 | 要求 5 GHz 热点、双频并发或 WPA3 热点的场景（见下方说明） |

---

## 功能一览

| 模块 | 说明 |
| --- | --- |
| 登录鉴权 | pbkdf2-sha256 密码散列、会话 Cookie、CSRF 校验、登录限流、安全响应头 |
| 状态总览 | 蜂窝、SIM、热点、网络共享、系统资源、流量、接口一览（并发采集，5 秒自动刷新） |
| 蜂窝网络 | 流量开关、APN 增删改与保存即拨号、网络模式、运营商扫描与注册、USSD、PIN/PUK 解锁（兼容新旧 mmcli）、飞行模式、模块重置 |
| 短信 | 列表/详情/发送/删除、全部已读、未读计数；新短信转发到 Bark / 钉钉 / 飞书 |
| 热点 | 2.4 GHz；SSID、密码、加密、隐藏、最大客户端、国家码、**自动信道扫描（1/6/11 选优）**；nmcli 或 hostapd 后端 |
| 网络共享 | **WiFi → USB** 与 **USB → WiFi** 两种模式；启用失败自动回滚、上游断线保持重试、重启后恢复、网页认证（captive portal）检测 |
| 客户端 | 在线/离线、信号、收发流量、备注、拉黑（nftables MAC 过滤 + 强制下线）、清除离线记录 |
| 局域网 | 路由器 IP、子网掩码、DHCP 范围、DNS、租期（保存后自动重新应用） |
| 流量 | 按账期（月）统计，保留最近 36 个账期历史，当前账期按日细分，实时速率、配额与超限封顶 |
| VPN | vmess / vless / trojan / ss 分享链接与手动录入（含 Reality）；节点管理、智能/全局分流、geo 文件在线同步、**透明代理**、健康看门狗、证书自动补全、连通性测试、原始配置编辑器 |
| FRPC | 内网穿透客户端管理：TOML 在线编辑（保存前自动 `frpc verify` 校验）、服务重启、日志查看 |
| 系统 | 设备信息、系统日志（可按单元过滤）、Ping / DNS 诊断、LED 手动与夜间定时控制、改密、改管理员名、会话时长、重启/关机/恢复出厂 |

---

## 快速开始

### 1. 确认设备环境

需要满足：

- 高通 8916（MSM8916）设备，已刷好 **OpenStick Debian**
- 可以通过 SSH 以 root 登录
- 设备可以访问互联网（安装依赖时需要）

查看 CPU 架构，决定下载哪个二进制：

```sh
uname -m
```

| 输出 | 使用 |
| --- | --- |
| `aarch64` | `msm8916d-linux-arm64`（最常见） |
| `armv7l` | `msm8916d-linux-armv7` |
| `x86_64` | `msm8916d-linux-amd64` |

### 2. 获取二进制

从项目的 GitHub Releases 下载对应架构文件；如果没有 Release，也可以自行编译：

```sh
git clone <你的仓库地址>
cd OpenStick-ZU801-WEB
./build.sh 1.0.0
```

产物在 `dist/`：

- `dist/msm8916d-linux-arm64`
- `dist/msm8916d-linux-armv7`
- `dist/msm8916d-linux-amd64`
- `dist/msm8916d-windows-amd64.exe`（仅用于 Windows 预览界面，不用于设备部署）

### 3. 安装到设备

```sh
scp dist/msm8916d-linux-arm64 root@192.168.68.1:/tmp/msm8916d
scp -r deploy root@192.168.68.1:/tmp/
ssh root@192.168.68.1

cd /tmp
sh deploy/install.sh /tmp/msm8916d --install-deps
```

`--install-deps` 会用 apt 安装缺失的系统组件。如果设备已经装好依赖，可以去掉这个参数。
安装脚本默认会立即启动服务；只想安装、不启动时加 `--no-start`。

### 4. 登录后台

浏览器打开设备地址（安装脚本结束时会打印实际地址，默认 `192.168.68.1`）：

```text
http://192.168.68.1
```

默认监听 **80 端口**。初始账号信息在：

```sh
cat /etc/msm8916d/initial-password
```

默认用户名是 `admin`（可在后台修改），密码是安装时生成的随机密码。

> **第一次登录后请立即修改密码**：系统 → 修改管理密码。

---

## 部署详解

### 系统要求

OpenStick Debian 建议安装以下组件：

```sh
sudo apt-get update
sudo apt-get install -y network-manager modemmanager hostapd dnsmasq iw nftables iproute2 rfkill ca-certificates
```

| 组件 | 用途 |
| --- | --- |
| NetworkManager（`nmcli`） | 热点、上游 Wi-Fi、蜂窝连接、共享模式切换 |
| ModemManager（`mmcli`） | 蜂窝模块、SIM、短信、USSD |
| hostapd | hostapd 后端热点、共享模式下的热点 |
| dnsmasq | DHCP / DNS |
| iw | 无线扫描、AP 能力检测、自动信道 |
| nftables（`nft`） | NAT 与客户端 MAC 过滤 |
| iptables | 流量计数与 VPN 透明代理（多数镜像已内置；缺失时流量计数回退网卡计数器，透明代理不可用） |
| rfkill | 飞行模式 |
| ca-certificates | Bark / 钉钉 / 飞书通知与 VPN 的 HTTPS 请求 |
| systemd | 开机自启与服务托管 |

缺少某个组件时，只有对应功能不可用，后台仍可启动。依赖缺失或关键命令执行失败时，
相关操作会返回错误，不会只改界面状态假装成功。

### 安装脚本做了什么

`deploy/install.sh` 会：

1. 检查并可选安装系统依赖；
2. 安装程序到 `/usr/local/bin/msm8916d`；
3. 首次安装时生成 `/etc/msm8916d/config.json` 和随机管理密码
   （写入 `/etc/msm8916d/initial-password`，修改密码后自动删除）；
4. 安装 `msm8916d.service`、`msm8916d-ap.service`、`msm8916d-dhcp.service`
   （以及 `msm8916d-emmc-led.service`，默认不启用）；
5. 自动把旧默认端口 `":8080"` 迁移为 `":80"`（原配置备份为 `.pre-80.bak`）；
6. 设置 `msm8916d.service` 开机自启并启动；
7. 打印管理地址、配置/状态路径和常用运维命令。

`msm8916d-ap.service` 和 `msm8916d-dhcp.service` 只在共享模式需要 hostapd 热点时由主程序
按需拉起，**不要手动设置开机自启**。

### 默认路径与端口

| 内容 | 路径 / 值 |
| --- | --- |
| 程序 | `/usr/local/bin/msm8916d` |
| 配置 | `/etc/msm8916d/config.json`（0600，原子写入并保留 `.bak`） |
| 状态 | `/var/lib/msm8916d/state.json` |
| 初始密码 | `/etc/msm8916d/initial-password` |
| 监听地址 | `:80`（可在配置中修改） |
| 服务 | `msm8916d.service` |

### 升级

升级只需要替换二进制并重启服务。已有配置和流量/短信状态会保留：

```sh
scp dist/msm8916d-linux-arm64 root@192.168.68.1:/tmp/msm8916d
scp -r deploy root@192.168.68.1:/tmp/
ssh root@192.168.68.1
cd /tmp && sh deploy/install.sh /tmp/msm8916d
```

或者手动替换二进制后执行：

```sh
systemctl restart msm8916d
```

> 前端页面是编译进二进制的，必须替换二进制并重启服务才会更新。静态资源带 `no-cache`
> 响应头，升级后**普通刷新浏览器即可**，不需要清缓存。
>
> 旧版本默认端口是 `8080`。新版本启动时会自动把 `":8080"` 迁移为 `":80"`，`install.sh`
> 也会做同样的迁移；自定义的其他端口不会被改动。**旧二进制本身不会迁移**，所以必须部署
> 新构建。

### 卸载

```sh
sh deploy/uninstall.sh          # 停止服务，删除程序与防火墙表；保留配置与状态
sh deploy/uninstall.sh --purge  # 连同 /etc/msm8916d 和 /var/lib/msm8916d 一起删除
```

> 卸载脚本不会处理 `msm8916d-emmc-led.service`；如启用过 `--emmc-led-off`，请手动
> `systemctl disable --now msm8916d-emmc-led` 并删除对应单元文件。

### 手动运行与调试参数

```sh
msm8916d -config /etc/msm8916d/config.json -state /var/lib/msm8916d/state.json -listen :80 -debug
```

| 参数 | 说明 |
| --- | --- |
| `-config` / `-state` | 配置 / 状态文件路径 |
| `-listen` | 监听地址（会保存进配置） |
| `-init` | 初始化配置与随机密码后退出（配合 `-password` 指定密码） |
| `-reset-password` | 生成新的随机管理密码并退出 |
| `-version` | 显示版本信息 |
| `-debug` | 输出带文件行的调试日志 |
| `-wifi-apply` | 应用当前 WiFi 配置（启动热点）后退出 |
| `-certfix` | 检测并自动补全当前 VPN 节点的中间证书后退出 |
| `-vpntest` | 通过本地代理做一次连通性测试并打印 JSON 结果 |

常用运维命令：

```sh
systemctl status msm8916d
journalctl -u msm8916d -f
msm8916d -version
msm8916d -config /etc/msm8916d/config.json -reset-password   # 生成新的随机密码
```

---

## 使用指南

### 状态总览

首页汇总蜂窝注册状态、SIM、热点、网络共享、系统资源、流量和网络接口。数据并发采集，
每 5 秒自动刷新（正在表单里输入时不会打断），适合快速判断设备当前是否正常。

### 蜂窝网络与 APN

- **APN**：配置内置 `cmcc` / `unicom` / `telecom` / `cbn` / `generic` 五套预置 APN，也可以
  新增或编辑（名称、APN、用户名/密码可选）。“保存并连接”会先保存配置，再立即拨号；
  拨号失败通过 `connect_error` 返回，配置仍然保留。
- **流量开关**：开启时用当前 APN 拨号，关闭时断开 PDP，不改变 APN 选择。
  关闭时会同时把相关 NetworkManager 连接设为 `autoconnect=no`，**重启后不会自己拨回来**；
  再次开启会恢复 `autoconnect=yes`。
- **拨号由谁负责**：`config.json` 的 `modem.connection_manager` 可选 `auto` / `mmcli` / `nmcli`
  （`auto` 时优先用 mmcli）。多数 OpenStick 镜像预置了一条 NetworkManager 的 `gsm` 连接并开着
  autoconnect，它和网页的 `mmcli --simple-connect` 会互相抢同一个 modem，二选一即可：
  1. 关掉那条连接的自动拨号（`nmcli connection modify <名字> connection.autoconnect no`），
     让程序用 mmcli 拨号；
  2. 或把 `connection_manager` 设为 **`nmcli`**、`connection_name` 指向它，让 NM 独占拨号
     （程序会复用该连接，保留你手工调过的 route-metric / DNS / MTU）。
- **网络模式**：可限制为 4G / 3G / 2G / 4G+3G 组合，具体取决于模块支持；`auto` 会真正发给
  modem 以复位之前锁定的模式。
- **漫游**：`modem.allow_roaming` 默认允许。
- **IP 类型**：`modem.ip_type` 可选 `ipv4` / `ipv6` / `ipv4v6`。
- **模块编号会变**：`mmcli` 的 modem 索引在反复重连后可能变成 1、2…，程序会自动回退到
  `modem-list` 里的第一个，不用手改 `modem.index`。
- **USSD**：发起 / 回复 / 取消，代码长度与字符有校验。
- **运营商**：扫描周边网络并显示信号，可注册到归属网络或指定 MCCMNC。
  插的是联通卡却驻留到移动（46000）时，网络只给 `limited` 服务，表现为能扫到归属网络但一直
  `registration: idle`。给连接加 `gsm.home-only yes` 即可。
- **PIN / PUK**：
  - 不同 ModemManager 版本的 mmcli 选项不一样 —— 1.22 及以前是 SIM 对象动作
    `-m N --sim S --pin=PIN`，1.26 以后改成 `-m N --sim-pin=PIN`。程序先试旧写法，
    只在报“选项不认识”时回退，并且只有当 PIN 重试次数没有变化（证明 PIN 根本没送到卡上）
    时才重发，避免白白消耗重试机会。
  - PIN 只在解锁时使用，不会写入配置或状态文件；每次设备上电后需要在页面上重新输入。
  - SIM PIN2 / PUK2 属于非阻塞锁（只影响 FDN），不会拦截注册和上网。
- **模块重置**：蜂窝页提供一键 `mmcli --reset`。
- **飞行模式**：
  - 开启后依次执行 `nmcli radio wwan off`、`rfkill block wwan`、`mmcli --disable`
    （存在哪个就用哪个，至少一个成功才算成功），彻底关闭蜂窝射频以降低发热，
    **Wi-Fi 热点不受影响**。
  - 退出时依次执行 `rfkill unblock wwan`、`nmcli radio wwan on`、`mmcli --enable`，然后等
    待注册成功（最多 45 秒）。
  - 进入飞行模式时如果流量处于开启状态，退出后会自动用当前 APN 拨号；进入时流量是关闭的，
    退出后只恢复信号、不拨号。该状态保存在配置中，重启后仍保持飞行模式（启动时自动重新
    关闭射频）。
  - 飞行模式期间点击“开启流量”会提示先退出飞行模式。
  - 系统里三个工具全都不存在，或存在的工具全部执行失败时，操作会返回错误并保持飞行模式
    关闭，不会假装成功。

#### 4G 永远拨不上号？先看基带固件

有些 OpenStick 镜像自带的是 **M8936** 的 MPSS 固件，装到 M8916 的 UFI 板子上会这样：

| 现象 | 说明 |
|---|---|
| `mmcli -m any` 显示 `failed / sim-missing` 或 `disabled` | SIM 明明插着 |
| `AT+CPIN?` = `READY`，能读到 IMSI/ICCID | UIM 正常，只是射频起不来 |
| `qmicli -d /dev/wwan0qmi0 --dms-get-operating-mode` → `offline` | |
| `--dms-set-operating-mode=online` → `QMI error 52 DeviceNotReady` | |
| `AT+CFUN=1` → `Phone failure`，`AT+CSQ` → `99,99` | |

正确的固件版本是 `MPSS.DPM.1.0.c7-00193-M8916EAAAANVZM-1`（modem / mba / wcnss 三套必须同源）。
安装脚本会自动检查 `/lib/firmware/modem.mdt` 等三个文件的 sha256，不匹配就备份旧固件到
`/root/fw-backup-*` 并换成 `firmware/modem-m8916/` 里的正确版本，然后提示重启：

```sh
# 先把固件放到仓库根目录的 firmware/modem-m8916/（约 40 MB，不入库，见下）
sudo sh install.sh ./dist/msm8916d-linux-arm64 --fix-firmware
```

固件**不在仓库里**（40+ MB，已在 `.gitignore` 中忽略），自己取一份即可：

```sh
# 方式 A：从原厂 modem 分区解（它是 FAT16，里面是 image/ 下的 modem.* / mba.mbn / wcnss.*）
7z x modem.bin -o firmware-stock "image/modem.*" "image/mba.mbn" "image/wcnss.*"
mkdir -p firmware/modem-m8916
cp firmware-stock/image/modem.* firmware-stock/image/mba.mbn firmware-stock/image/wcnss.* firmware/modem-m8916/

# 方式 B：从已有的刷机包/备份里拷
cp /path/to/openstick-flash-kit/firmware/modem-m8916/* firmware/modem-m8916/
```

校验是否放对（三套必须同源）：

```sh
sha256sum firmware/modem-m8916/modem.mdt   # 568515ab…6524
sha256sum firmware/modem-m8916/mba.mbn     # 5d635f58…bc70
sha256sum firmware/modem-m8916/wcnss.mdt   # 2bc71936…846c
```

### 短信

支持短信列表、详情、发送、删除、全部已读和未读计数。短信依赖 ModemManager；
如果短信页为空，先在设备上确认：

```sh
mmcli -L
```

部分模块需要先解锁 PIN 才能收发短信；列表读取遇到“模块未启用”时会自动尝试启用一次。

页面布局：**发送短信 → 短信列表 → 短信转发**。即使没插 SIM 卡 / ModemManager 不可用，
发送框、列表和转发设置也都会照常显示，只在顶部加一条提示。

已读状态由后台自己记录（不改动 modem 里的短信），列表按最新在前排序；
发送支持 5–20 位号码、正文最多 1000 字。

#### PS-only（纯数据）设备收不到短信是正常的

LTE 上收发短信需要 **CS 域（SGs）或 IMS**。如果模块/卡是纯数据模式，页面会显示：

> 当前模块/卡为纯数据（PS-only）模式：LTE 收短信需要 CS/SGS，收发均不可用

判定依据是 ModemManager 报的 `ue-mode-operation: ps-1`（对应 `AT+CEMODE=3`）。
这种状态下 `AT+CEMODE=2` 可能被模块直接拒绝，设备侧无法绕过，需要一张开通短信的 SIM
（或支持 CS/PS 的模块固件）。解析层会把 `ps-1`/`ps-2` 判为 PS-only，`cs-ps-1`/`cs-ps-2`
则正常放行。

### 短信转发

在「短信 → 短信转发」中可以把新收到的短信推送到手机或群机器人，支持三种渠道：

| 渠道 | 需要填写 | 说明 |
| --- | --- | --- |
| Bark | 服务器地址（默认 `https://api.day.app`）、设备 Key | 可选分组和铃声；支持自建 Bark 服务 |
| 钉钉 | 机器人 Webhook | 机器人启用「加签」时填写签名密钥 |
| 飞书 | 机器人 Webhook | 机器人启用「签名校验」时填写签名密钥 |

页面会按所选渠道显示对应的配置步骤，并只展示该渠道需要的字段。行为说明：

- 只有**保存配置并启用转发之后新到达**的短信会被转发：启用时会先把设备里已有的短信记为
  基线跳过，不会突然补发一堆历史短信；
- 转发配置与短信列表相互独立：即使模块/SIM 异常导致短信列表加载失败，转发设置仍可正常
  打开、保存和测试；
- 后台按设定间隔（默认 60 秒，范围 15–3600 秒）轮询模块，通过指纹去重（保留最近 500 条 /
  30 天），重启后不会重复推送；
- 只转发接收方向（`received`）的短信；发送记录不会转发；
- 每条短信会发往所有「已启用」的渠道，单个渠道失败只记录日志，不影响其他渠道；
- 「测试」按钮用表单里当前填写的内容发送一条示例消息（无需先保存），便于先验证 Webhook；
- 三个渠道都是 HTTPS 请求，依赖系统 CA 证书。精简 rootfs 里常常没有
  `/etc/ssl/certs/ca-certificates.crt`，这时「测试」会报
  `x509: certificate signed by unknown authority`。装 `ca-certificates` 后**重启 msm8916d**
  （Go 会缓存证书池）即可；`install.sh --install-deps` 已经包含这个包。
- Webhook、设备 Key 和签名密钥以明文保存在 `/etc/msm8916d/config.json`（0600），备份和导出
  配置时请注意。

### Wi-Fi 热点

- 高通 8916 的板载无线网卡只支持 **2.4 GHz**。页面固定显示 2.4 GHz，信道范围 `1–14`
  （也可选自动）。旧配置中的 5 GHz 设置会在加载时自动改回 2.4 GHz / 自动。
- **自动信道**：选「自动」时先通过 NetworkManager 扫描（不可用时回退 `iw scan`），从
  **1 / 6 / 11** 三个不重叠信道里挑最空闲的一个；扫描失败退回默认值 6。
- 可设置 SSID、密码、隐藏网络、最大客户端数（默认 10，1–64）和国家代码（默认 CN）。
  最大客户端和国家码在 hostapd 后端生效。
- **加密方式实际可用的只有 WPA2-PSK 和开放网络**。界面上仍可选 WPA3 / WPA2-WPA3 混合，
  但本机 wcn36xx 驱动不支持 PMF（802.11w），装管理帧密钥会失败、接口起不来，因此这两种
  会在启动时**自动按 WPA2 运行并记录日志**。需要连接 WPA3-only 的上游 Wi-Fi 没有问题
  （客户端方向支持 SAE，见“网络共享”）。
- 后端可选 `nmcli`、`hostapd` 或自动检测。切换后端可以排除 NetworkManager 的干扰
  （hostapd 后端会先停掉系统的 hostapd/dnsmasq，避免端口/网卡冲突）。
  老 NetworkManager（如 Debian 11 的 1.30）在 shared 模式不支持 `ipv4.dns`，程序会自动
  忽略并记日志。
- **停止热点**会先暂停自动状态机，再关闭 NetworkManager 热点连接并禁用其自动重连、停止
  hostapd/dnsmasq 和桥接单元，最后逐项验证。只有确认 AP 真正停止后才提示成功，仍在运行时
  会返回具体是哪一项没停（例如 `hostapd 仍在运行，停止热点失败`）。

### 网络共享（WiFi ↔ USB）

共享页面提供两种模式（下拉二选一），都不需要 AP+STA 并发，适合高通 8916 这类单无线
接口设备：

| 模式 | 上行 | 下行 | 典型场景 |
| --- | --- | --- | --- |
| **WiFi → USB** | `wlan0` 连上游 Wi-Fi | `usb0` 给电脑供网 | 没插卡/没开流量，家里有路由器 |
| **USB → WiFi** | `usb0`（电脑共享网络给设备） | `wlan0` 发热点 | 电脑有网，想让手机等无线设备上网 |

> 「WiFi → WiFi 无线中继」（单网卡同时做 STA 和 AP）已从页面移除：本机 wcn36xx 单 vif，
  无法并发。后端仍保留 `ap_sta` 模式，供外接 USB 无线网卡或确信驱动可用时手工启用
  （手改 `config.json` 的 `wifi.bridge.mode`，驱动未声明并发时可勾选 `force`）。

#### WiFi → USB（无线转 USB）

适用场景：**没有启用蜂窝数据时**，设备连接一个上游 WiFi（例如家里的路由器），通过 USB
口给电脑、路由器等下游设备提供网络。`wlan0` 只作为 STA。

实现方式：

1. 记住并停用当前热点，`wlan0` 通过 NetworkManager 连接上游 WiFi（自动尝试重连，
   `autoconnect-priority 100`），上游加密可选自动（先试 WPA2，连不上自动改 WPA3/SAE）、
   WPA2、WPA3 或开放，支持隐藏网络；
2. `usb0` 继续由系统 USB 连接（默认 `USB`）提供地址；
3. DHCP 由系统 dnsmasq 下发，**网关为 usb0 实际 IP**（旧版本曾误发热点网关导致客户端
   无网，已修复），DNS 为 `223.5.5.5` / `119.29.29.29`；
4. 开启 IPv4 转发；nftables 的 `inet msm8916d_bridge` 表对 `usb0 <-> wlan0` 做转发放行和
   `masquerade`。

页面支持：上游 SSID、密码、加密方式、附近 WiFi 扫描、上游路由优先级（metric，默认 50）、
未启用蜂窝数据时自动启用、**网页认证检测**。

- **流量优先**：一旦开启蜂窝流量，共享立即自动停用并恢复本机热点；数据开启期间不能手动
  启用共享；
- **上游断线保持运行**：上游 WiFi 失去地址时不会自动停用，而是每分钟持续尝试重连；
- **启动失败自动回滚**并恢复原热点，避免设备失联；
- **重启后自动恢复**上次已启用的共享（若蜂窝数据已启用则跳过）；
- **网页认证检测**：探测上游是否被 captive portal 拦截（依次尝试 Google / 华为 / Apple 的
  探测地址），并给出认证页面地址；在连接本设备的电脑浏览器里打开该地址完成登录即可。

> 启用本模式会关闭本机热点。此时请通过 USB 地址访问管理页：`http://192.168.68.1`。

#### USB → WiFi（电脑供网，设备当热点）

适用场景：电脑有网络，把网络通过 USB 口共享给设备，设备再用板载网卡发射热点，供手机等
无线设备使用。

前置条件：在电脑上对这块 USB 网卡开启“网络共享”：

- **Windows**：适配器属性 → 共享 → 允许其他网络用户连接（ICS 默认网段 `192.168.137.x`）；
- **Linux**：给上网接口做 NAT，或用 NetworkManager 的共享模式，并把地址段配成
  `192.168.137.1/24`。

实现方式：

1. `usb0` 变成 WAN 侧，程序创建临时 NetworkManager 连接，固定地址 **`192.168.137.2/24`**、
   网关 `192.168.137.1` —— 保证管理页面稳定可达；
2. 程序会实际验证电脑真的在转发流量（向 `223.5.5.5:443` 发起连接），没有共享会直接报错
   并恢复原状，不会假装成功；
3. `wlan0` 由 hostapd 发射热点，地址为局域网 IP（默认 `192.168.68.1`），信道用热点配置
   或自动扫描选优；
4. nftables 对 `wlan0 <-> usb0` 做转发和 `masquerade`。

管理地址：

```text
USB 侧：http://192.168.137.2/
热点侧：http://192.168.68.1/（局域网 IP，与普通热点一致）
```

切换失败（例如电脑没开共享）会自动回滚：先恢复 USB 原连接，再恢复普通热点，手机始终
能连上设备管理。

#### 共享与蜂窝数据的关系（自动状态机）

- **蜂窝数据永远优先**：检测到流量开启会自动停用共享并恢复热点；
- 手动拨号 / 断网后 5 秒内立即重新评估，不等下一轮；
- 自动启用失败会退避 5 分钟再试，手动启用成功后立即清除退避；
- 手动“停止热点”后，自动状态机暂停，不会自己把热点/共享拉回来，直到下次保存热点配置
  或再次启用；
- 看门狗每 60 秒巡检：hostapd 意外退出会自动重启 AP；USB 下游没地址会重新连接；
  **上游断线只重试、永不停用**，只有操作者或蜂窝数据能停它。

#### 关于 AP+STA 并发（无线中继）

高通 8916 常见的 WCN3620 / wcn36xx 在本项目使用的内核/固件下只能有一个活动接口：`wlan0`
作 STA 时再建 `uap0` 会被驱动降级成 managed，hostapd 起不来。因此：

- 网页已移除「WiFi → WiFi 中继」；
- 确实需要“上游 WiFi + 本机热点”同时工作时，请**外接一块 USB 无线网卡**（程序会自动检测
  第二块无线网卡并提示可用），或插 SIM 卡走 4G + 热点方案。

### 客户端管理

- 三来源合并判定在线状态：无线 station 表、DHCP 租约、内核邻居表 —— USB 共享客户端
  （没有无线 station 记录）也能正确显示在线；
- 查看在线/离线客户端、信号强度（dBm）、收发流量、连接时长；
- 给客户端设置备注（最多 64 字）；最多记住 256 个历史客户端；
- 拉黑/解黑：nftables `inet msm8916d_filter` 的 MAC 地址集合过滤，拉黑时通过
  `hostapd_cli` 把在线设备强制下线；
- 清除离线记录（在线的保留）。

### 局域网 / DHCP

可修改路由器 IP、子网掩码、DHCP 地址范围、DNS（最多 4 个）和租期。保存后自动重新应用
热点配置。校验规则：掩码 /8–/30；路由器 IP 不能是网络/广播地址；DHCP 范围必须与路由器
同网段、不得包含路由器 IP。

> 修改局域网 IP 后，后台管理地址也会变化。请确保新地址可达，并提前保留 SSH 或 USB 网络
> 作为恢复手段。

### 流量统计

- 账期按“每月重置日”划分（默认 1 号，即自然月），重置日可设为 1–28。
- 当前账期的总流量、上下行、实时速率和配额显示在流量页顶部；每 10 秒采样一次。
- **月度历史**保留最近 36 个已结束账期；账期切换时自动归档并清零当前账期。
- **本账期每日流量**按本地自然日拆分，从账期开始到今天逐日列出，没有流量的日期显示 0。
- 日/月数据随 `/var/lib/msm8916d/state.json` 持久化（至少每 60 秒落盘一次）。
  - “重置本账期”只清当前账期和每日明细，月度历史保留；
  - “重置累计流量”会连同历史一起清除。
- 可设置流量配额并在超限时断网（`data.enforce_quota`）：
  - 超限后进入**封顶状态**：自动断开蜂窝连接、关掉 NetworkManager 的自动重连（防止
    “拨上又被踢”的循环）、把重复踢断限流到每 30 秒一次；
  - 封顶期间网页上的“开启流量”会被直接拒绝并提示；
  - 解除方式：流量页的**“解除封顶”**按钮、调高配额、关闭“达到配额后自动断网”、
    重置本账期，或等到下一个账期；
  - “解除封顶”会记录本账期不再执行：即使仍超配额也不再断网，下个账期自动恢复执行。

> **计数是怎么来的**：每 10 秒读一次 `iptables -t mangle` 里的两条规则
> （`PREROUTING -i wwan0` 记下行、`POSTROUTING -o wwan0` 记上行，注释分别是
> `msm8916d-rx` / `msm8916d-tx`），覆盖设备自身流量和热点/USB 转发流量。规则由程序自动
> 创建；iptables 不可用时回退网卡计数器。
>
> 不用网卡计数器是因为 MSM8916 + bam-dmux 的 `/sys/class/net/wwan0/statistics` 恒为 0；
> 不用 `qmicli --wds-get-packet-statistics` 是因为 bam-dmux 的 QMI 端点只允许一个客户端，
> 采样会把 ModemManager 踢下线（表现为模块反复重新枚举）。

### VPN（v2ray）

思路和 OpenWrt 的 `luci-app-v2ray` 一致：**粘贴分享链接 → 生成 v2ray 配置 → 起服务**。

#### 节点导入与管理

- 支持 `vmess://`、`vless://`、`trojan://`、`ss://` 四种分享链接（含 SIP002 与旧式 ss 链接），
  自动解析协议、地址、端口、UUID/密码、加密、传输方式（tcp/ws/grpc/h2）、TLS、SNI、path、
  host，以及 **vless + Reality**（`pbk` / `sid` / `spx`）。
- 也可以在页面上**手动填写**服务器参数；当前配置文件里已有、但不在列表中的服务器会显示
  为“（当前配置）”，可一键收编进列表。
- 节点存在 `/var/lib/msm8916d/state.json` 里，页面只显示打码后的凭据（`abcd…ef`）；
  支持编辑、删除、切换；相同 地址+端口+协议+凭据 的节点自动去重。
- 选中节点后立即生成 `/etc/v2ray/config.json` 并重启服务。

#### 代理端口与分流

- 配置里固定生成两个入站：**SOCKS5**（默认 1080，含 UDP）和 **HTTP**（默认 1081）；
  「允许局域网设备使用」打开时监听 `0.0.0.0`，热点/USB 客户端可以直接把代理指向
  `192.168.68.1:1080`；关闭则只监听 `127.0.0.1`。
  > 注意：局域网开放时代理端口不设认证，连上热点/USB 的人都能使用，建议只在可信环境开启。
- 出站是当前节点 + `direct` + `block`。
- 分流模式两种：
  - **智能分流**（默认）：国内域名/IP 与内网直连（`geosite:cn`、`geoip:cn` 等），其余走节点；
    需要 `geo_path`（默认 `/usr/lib/v2ray`）下有 `geoip.dat` / `geosite.dat`，缺失时自动退回
    全局模式（页面会提示“缺失”）；
  - **全局代理**：除内网外全部走节点。
- **geo 文件在线同步**：一键从 `Loyalsoldier/v2ray-rules-dat` 下载（GitHub 直连不稳时自动
  走 gh-proxy 等镜像），页面显示进度，完成后自动重启 v2ray 生效。

#### 透明代理

打开「透明代理」开关后，**设备自身 + USB / 热点客户端的所有 TCP 流量自动走节点，无需任何
设置**。实现细节：

- v2ray 增加一个 `dokodemo-door` 入站（默认端口 **12345**），配合 iptables `nat REDIRECT`
  把 PREROUTING（局域网客户端）和 OUTPUT（设备自身）的 TCP 流量重定向进去
  （本内核未开启 `CONFIG_NFT_REDIR`/`TPROXY`，因此用 legacy iptables）；
- 内网网段、代理端口和 v2ray 自身出站（mark 255）都会绕过，管理页面、SSH 不受影响；
- 透明端口只接受被重定向的连接，外部直连会被丢弃；
- **HTTP/3（QUIC，UDP 443）会被拒绝**，强制客户端回落到 TCP，避免一半流量绕过代理；
- **IPv6 出口被拒绝**（节点通常没有可用 v6 出口），客户端自动回落 IPv4；
- 只重定向 TCP，**不做 DNS 劫持**。

> **警告**：开启后所有 TCP 流量都依赖节点；VPN 停止或节点不可用时整机与客户端会断网。
> 程序内置了三道保险：
> 1. v2ray 服务退出/被停止时，重定向规则会被自动卸载；
> 2. **健康看门狗**（见下）会在节点持续不可用时自动停掉 VPN 并恢复直连；
> 3. 排查问题时先关掉这个开关。

#### 健康看门狗

仅透明代理模式下生效：每分钟探测一次——

- 隧道：通过 SOCKS5 入站向 `www.gstatic.com:443` 做一次 CONNECT（无 SOCKS 端口则走 HTTP）；
- 上行：带 mark 255 的直连探测 `223.5.5.5:443`（绕开重定向）。

隧道连续 **5 分钟**不可用、而上行本身正常时，自动停止 VPN 并卸载重定向，页面上留下
“MM-DD HH:MM 自动停止：节点连续 5 分钟不可用”的记录；手动再次启动后清除。

#### 证书自动补全

只发送叶子证书是常见的 nginx 配置错误，会导致 v2ray 报
`x509: certificate signed by unknown authority`。修复方式二选一：

- 页面按钮「修复证书」或命令行 `-certfix`：程序读取当前节点的服务器证书，沿 AIA 地址
  逐级下载缺失的中间证书，安装到 `/usr/local/share/ca-certificates/` 并刷新信任库，
  然后复验证书链；
- 每次 start/restart 后，程序还会自动检查 v2ray 日志，发现证书错误就自动执行一次上述流程。

#### 连通性测试

页面「测试代理」按钮（或 `-vpntest`）会通过本地代理实测：

- 隧道延迟（`generate_204` 探测）；
- **出口 IP 与国家**（Cloudflare / ipify）；
- 直连基线延迟（带 mark 255，绕开透明重定向）。

#### 原始配置编辑器

页面上可以直接编辑完整的 v2ray 配置 JSON（适合从 v2rayN 粘贴整份配置）。保存前会先跑
`v2ray test -c` 校验，不通过就不碰正在运行的服务；透明代理开启时会自动补上 dokodemo
入站和出站 mark，避免“重定向没有监听”或“把隧道自己也抓进来”。

#### 服务管理与前置条件

**前置条件**：设备上要有 v2ray 或 xray 可执行文件，并配好 systemd 单元：

```sh
# 1) 放二进制（arm64）
install -m 0755 v2ray /usr/local/bin/v2ray

# 2) 安装启动脚本与单元
install -m 0755 deploy/v2ray-run.sh /usr/local/sbin/v2ray-run.sh
install -m 0644 deploy/v2ray.service /etc/systemd/system/v2ray.service
systemctl daemon-reload
systemctl enable v2ray        # 不用 --now，启停交给后台
```

`v2ray-run.sh` 会自动区分 v2ray 4.x（`-config`）和 v2ray 5.x / xray（`run -c`），
换二进制不用改单元。

**启停跟随上次操作**：页面上的启动/停止会记录意图，设备重启后自动恢复到上次的状态
（上次是停的就会停掉自启的 v2ray）；停止时同步卸载透明重定向。

### FRPC

「FRPC」页直接管理设备上的 frp 客户端（内网穿透）：

- 显示服务状态、frpc 版本、配置路径（默认 `/etc/frp/frpc.toml`）和日志路径；
- **TOML 在线编辑器**（CodeMirror）：保存时先写临时文件跑 `frpc verify` 校验，通过才落盘
  （0600）；服务在运行会自动重启并确认状态；
- 一键重启 frpc（重启后等待确认服务真正起来）；
- 日志读取：设置日志文件路径后可按行数查看（默认 200 行，最新在最上方，单次最多读末尾
  4 MiB）。

### 系统与诊断

- **设备信息**：机型、内核、系统版本、运行时间、负载、内存/交换、CPU 核数/频率/调度器、
  温度、电池（电量/状态/电压）、磁盘占用。
- **系统日志**：默认读取 journalctl（可按单元过滤：msm8916d / frpc / NetworkManager /
  ModemManager / hostapd / dnsmasq），行数 10–1000 可配（默认 200），最新在最上方；
  没有 journalctl 时回退 `/var/log/syslog` 等文件。
- **Ping / DNS 诊断**：网络页提供 Ping（1–10 次，默认 4）与 DNS 解析（`getent`）。
- **LED 控制**：
  - 逐个查看 / 调节每颗 LED 的触发器与亮度；
  - 一键**完全关闭**所有可控指示灯，或设置**夜间自动熄灭**时间段（默认 22:00–07:00，
    支持跨午夜，使用设备本地时区，每 30 秒重算，手动改动不会被计划覆盖）；
  - 关灯时除 sysfs LED 外，还会停掉 `openstick-leds` 服务并直接拉低板载的红色电源灯 /
    绿色网络灯（GPIO6/7），恢复时按快照还原；
  - **eMMC 活动灯不参与常规控制**——动它的触发器可能扰动存储控制器导致内核重启。
    确有必要时用 `install.sh --emmc-led-off` 安装独立的安全关闭服务（带重启环保护：
    上一次尝试未完成会自动禁用，日志在 `/var/log/msm8916d-emmc-led.log`）。
- 修改管理密码（8–128 位，成功后踢掉其他会话）、修改管理员用户名、会话时长（1–720 小时）。
- 重启 / 关机 / 恢复出厂（可分别用 `system.allow_*` 禁用；网页响应发出后再执行）。

> 恢复出厂设置默认**保留管理员用户名、密码、会话时长和监听地址**，避免设备变成无凭证
> 状态；其余配置和状态（流量、短信已读、客户端记忆、黑名单、VPN 节点等）全部清空。

---

## 重要注意事项

1. **必须先有 OpenStick Debian**
   本项目不是刷机包，不负责解锁、刷写引导或安装 Debian。

2. **高通 8916 只支持 2.4 GHz Wi-Fi**
   页面不会提供 5 GHz 选项。旧配置里的 5 GHz 频段和 5G 信道会自动改回 2.4 GHz / 自动。

3. **热点不支持 WPA3**
   wcn36xx 驱动不支持 PMF（802.11w），选 WPA3 / 混合模式会自动按 WPA2 启动并记录日志；
   请使用 WPA2 或开放网络。连接 WPA3 的上游 Wi-Fi（客户端方向）不受影响。

4. **单网卡无法 AP+STA 并发**
   网页已移除「WiFi → WiFi 中继」。需要“上游 WiFi + 本机热点”同时工作时，请外接一块
   USB 无线网卡，或插 SIM 卡走 4G + 热点方案。

5. **网络共享与蜂窝数据互斥**
   蜂窝数据永远优先：数据开着时不能启用共享，数据开启后共享会自动停用；
   SIM 卡插拔本身不会改变共享状态。

6. **默认端口 80，未启用 TLS**
   后台只适合在局域网使用。需要公网访问时，请通过 frp、VPN 或带 TLS 的反向代理，
   不要把 80 端口直接暴露到公网。

7. **程序需要 root 权限**
   它会修改网络配置、hostapd/dnsmasq 配置、iptables/nftables 规则和 systemd 服务。请只从
   可信来源获取二进制，并在升级前备份配置。

8. **不要把辅助服务设为开机自启**
   `msm8916d-ap.service` 和 `msm8916d-dhcp.service` 只由主程序按需拉起，手动 enable 可能与
   普通热点冲突。

9. **修改网络配置可能导致失联**
   修改局域网 IP 或切换共享模式时，管理页面可能短暂断开。请提前准备 SSH、USB 网络
   或串口作为恢复通道。

10. **Windows 版仅用于预览**
    Windows 构建可以查看界面、调用部分 API（首次运行默认监听 `127.0.0.1:80`），但蜂窝、
    热点、网络共享等依赖 Linux 组件，无法真正工作；DNS 诊断依赖 `getent`，Windows 上不可用。

11. **旧二进制不会自动迁移端口**
    升级到 80 端口必须部署新构建；只改 `config.json` 而不重启也不会生效。

---

## 配置与状态文件

默认配置 `/etc/msm8916d/config.json`（0600，原子写入，保留 `.bak`）。主要字段：

```jsonc
{
  "listen": ":80",
  "admin_user": "admin",
  "password_hash": "pbkdf2-sha256$...",
  "session_hours": 12,
  "language": "zh",
  "modem": {
    "backend": "auto",               // 遗留字段，实际拨号看 connection_manager
    "index": "0",
    "connection_manager": "auto",    // auto | mmcli | nmcli
    "connection_name": "",           // nmcli 拨号使用的连接名，默认 msm8916d-modem
    "interface": "wwan0",
    "allowed_modes": "auto",         // auto | 4g | 3g | 2g | 4g3g
    "allow_roaming": true,
    "ip_type": "ipv4",               // ipv4 | ipv6 | ipv4v6
    "apn_profiles": [],             // 内置 cmcc/unicom/telecom/cbn/generic 五套
    "active_profile": "cmcc",
    "flight_mode": false,
    "flight_resume_data": false
  },
  "wifi": {
    "backend": "auto",               // auto | nmcli | hostapd | none
    "interface": "wlan0",
    "ssid": "4G-UFI-XX",
    "password": "1234567890",
    "security": "wpa2",              // wpa2 | wpa3 | wpa2wpa3 | open（wpa3 系按 wpa2 启动）
    "band": "bg",                    // 仅 2.4 GHz，强制
    "channel": 6,                    // 0 = 自动扫描选优
    "hidden": false,
    "max_clients": 10,
    "country": "CN",
    "apply_on_start": true,
    "bridge": {
      "mode": "usb",                 // usb | usb_ap（ap_sta 仅后端保留，需手改）
      "downstream_interface": "usb0",
      "enabled": false,
      "usb_connection": "USB",       // usb_ap 退出时要恢复的 USB 连接
      "auto": true,
      "force": false,                // 仅 ap_sta：驱动未声明并发时仍尝试
      "ap_interface": "auto",        // 仅 ap_sta：uap0 / 外接网卡
      "upstream_ssid": "",
      "upstream_password": "",
      "upstream_security": "wpa2",   // auto | wpa2 | wpa3 | open
      "upstream_hidden": false,
      "upstream_connection": "msm8916d-upstream",
      "route_metric": 50,
      "channel": 0                   // 仅 ap_sta：0 = 跟随上游
    }
  },
  "lan": {
    "ip": "192.168.68.1",
    "netmask": "255.255.255.0",
    "dhcp_start": "192.168.68.100",
    "dhcp_end": "192.168.68.200",
    "dns": ["223.5.5.5", "119.29.29.29"],
    "lease_time": "12h"
  },
  "data": {
    "interface": "wwan0",
    "quota_bytes": 0,
    "reset_day": 1,
    "enforce_quota": false
  },
  "sms": {
    "forward_enabled": false,
    "poll_seconds": 60,
    "providers": [
      {
        "name": "我的手机",
        "type": "bark",              // bark | dingtalk | feishu
        "enabled": true,
        "url": "https://api.day.app",
        "token": "Bark 设备 Key",
        "secret": "",                // 钉钉/飞书签名密钥（可选）
        "group": "",                 // Bark 分组（可选）
        "sound": ""                  // Bark 铃声（可选）
      }
    ]
  },
  "vpn": {
    "binary": "/usr/local/bin/v2ray",
    "config_path": "/etc/v2ray/config.json",
    "service_name": "v2ray",
    "socks_port": 1080,
    "http_port": 1081,
    "allow_lan": true,
    "routing_mode": "smart",         // smart | global
    "geo_path": "/usr/lib/v2ray",
    "log_path": "/var/log/v2ray/error.log",
    "transparent": false,
    "transparent_port": 12345
  },
  "system": {
    "allow_reboot": true,
    "allow_poweroff": true,
    "allow_factory_reset": true,
    "log_lines": 200,
    "frpc_log_path": "/var/log/frpc.log",
    "frpc_config_path": "/etc/frp/frpc.toml",
    "led_off": false,
    "led_schedule_enabled": false,
    "led_off_time": "22:00",
    "led_on_time": "07:00"
  }
}
```

状态文件 `/var/lib/msm8916d/state.json` 保存：流量累计与月度/每日明细、配额封顶标记、
短信已读标记与转发指纹、客户端历史和 MAC 黑名单、VPN 节点与启停意图、安装标识。

备份与迁移时，建议同时备份：

```sh
tar czf msm8916d-backup.tgz /etc/msm8916d /var/lib/msm8916d
```

### 修改管理密码

- 后台：系统 → 修改管理密码；
- 命令行：

  ```sh
  msm8916d -config /etc/msm8916d/config.json -reset-password
  ```

  该命令会生成随机密码并写入 `/etc/msm8916d/initial-password`。

通过后台修改密码成功后，`/etc/msm8916d/initial-password` 会被自动删除。

---

## 安全建议

- 第一次登录后立即修改默认随机密码，并考虑修改默认管理员用户名；
- 不要直接把 80 端口暴露到公网，使用 VPN、frp + HTTPS 或反向代理；
- 定期备份 `/etc/msm8916d` 和 `/var/lib/msm8916d`；
- 不要从不可信来源下载二进制，升级前核对文件来源（Releases 附带 SHA256SUMS）；
- 如果设备丢失或转手，执行恢复出厂或 `uninstall.sh --purge` 清除配置和流量/短信状态。

程序本身已包含：

- 密码使用 pbkdf2-sha256（210000 次迭代）散列存储，修改密码会踢掉其他会话；
- 登录失败按 IP 限流（5 分钟内 6 次失败即封禁，失败额外延迟 200ms）；
- 会话默认 12 小时（1–720 可配），最多 16 个并发会话，剩余不足一半时自动续期；
- 所有写接口要求 CSRF Token（`X-CSRF-Token` 头）；
- Cookie 为 `HttpOnly` + `SameSite=Strict`；
- 响应头启用 CSP、`X-Frame-Options: DENY`、`nosniff`、`no-referrer`、`noindex` 等；
- 外部命令参数经过白名单/格式校验，请求体限制 1 MiB，避免注入。

---

## 常见问题

**后台打不开？**

```sh
systemctl status msm8916d
journalctl -u msm8916d -b
ss -lntp | grep :80
```

确认 80 端口没有被其他服务占用，设备防火墙没有拦截，并且浏览器访问的是设备当前 IP。

**升级后界面没变化？**

前端是编译进二进制的，必须替换 `/usr/local/bin/msm8916d` 并重启服务。静态资源带
`no-cache`，升级后普通刷新浏览器即可；只执行 `git pull` 或刷新页面不会更新界面。

**热点选了 WPA3 起不来？**

正常现象：wcn36xx 驱动不支持 PMF，程序会自动按 WPA2 启动并记录日志
（`journalctl -u msm8916d | grep WPA3` 可见）。请使用 WPA2 或开放网络。

**热点起不来？**

确认 `hostapd` 配置和网卡名（默认 `wlan0`）。可以切换到 hostapd 后端排除 NetworkManager
干扰：

```sh
journalctl -u NetworkManager -u msm8916d -f
```

**点击“停止热点”没有效果？**

程序会先暂停自动状态机，再逐项关闭 NetworkManager 连接、hostapd/dnsmasq 和桥接单元，
最后验证。如果仍然失败，页面会显示具体是哪一项还在运行（例如
`hostapd 仍在运行，停止热点失败`），根据提示处理即可。

**WiFi 共享提示驱动不支持？**

「WiFi → WiFi 中继」需要驱动声明 managed + AP 并发。高通 8916 的 wcn36xx 单 vif，
无法并发，页面已移除该模式，改用 WiFi → USB / USB → WiFi。如果页面仍显示旧版
“AP 网卡/信道/强制启用”字段，说明设备上还是旧二进制，请重新部署并刷新浏览器。

**启用共享后管理页面打不开？**

- WiFi → USB 模式：热点已关闭，请通过 USB 地址访问：`http://192.168.68.1`；
- USB → WiFi 模式：USB 侧固定为 `http://192.168.137.2/`，热点侧为局域网 IP
  （默认 `http://192.168.68.1/`）。

若上游连接失败，程序会自动恢复原热点。若设备彻底失联，可通过 USB 网络或串口登录，
停用共享：

```sh
systemctl stop msm8916d
# 编辑 /etc/msm8916d/config.json，把 wifi.bridge.enabled 改为 false
systemctl start msm8916d
```

**流量统计为 0？**

计数来自 `iptables -t mangle` 的两条规则（见“流量统计”一节），到“流量 → 统计网卡”
确认选择的是实际上网网卡（蜂窝通常是 `wwan0`），再检查规则是否在：

```sh
iptables -t mangle -L PREROUTING -v -x -n | grep msm8916d-rx
iptables -t mangle -L POSTROUTING -v -x -n | grep msm8916d-tx
```

没有 iptables 时会回退网卡计数器；在 MSM8916 + bam-dmux 上网卡计数器恒为 0，需要安装
iptables。

**4G 一直拨不上、日志里每秒几十条重试？**

检查 `autoconnect-retries` 是不是 `0`（无限重试）：NetworkManager 会在拨号失败后
立刻重试，把模块的注册流程打断，表现为 `registration: idle` 且怎么重启模块都没用。

```sh
nmcli -f connection.autoconnect,connection.autoconnect-retries connection show modem
nmcli connection modify modem connection.autoconnect-retries 5
nmcli connection modify modem connection.autoconnect yes
```

改完后重启一次设备最稳（模块的 NAS 状态也会一起清掉）。

**短信 / 模块不可用？**

确认 ModemManager 正在运行，并且能看到模块：

```sh
systemctl status ModemManager
mmcli -L
```

部分模块需要先解锁 PIN；模块/卡为 PS-only（纯数据）模式时收发短信本身就不可用
（见“短信”一节）。

**VPN 测试报证书错误？**

`x509: certificate signed by unknown authority` 说明服务器只发了叶子证书。用页面上的
「修复证书」按钮（或 `-certfix`）自动从 AIA 下载中间证书；也检查设备是否装了
`ca-certificates`，装完记得重启 msm8916d。

**开启透明代理后整机断网？**

节点挂了或配置有误。程序会在 v2ray 退出时自动卸载规则、在节点连续 5 分钟不可用时自动
停止 VPN；仍连不上就先关掉「透明代理」开关恢复直连，再用「测试代理」排查节点。

**忘记管理密码？**

```sh
msm8916d -config /etc/msm8916d/config.json -reset-password
cat /etc/msm8916d/initial-password
systemctl restart msm8916d
```

用新密码登录后请立即修改。

---

## 开发与构建

要求：

- Go **1.23+**
- Linux 或 Windows 开发机
- 交叉编译不需要目标设备上的 Go 环境

构建全部目标：

```sh
./build.sh 1.0.0
```

Windows PowerShell：

```powershell
.\build.ps1 -Version 1.0.0 -Go "C:\Program Files\Go\bin\go.exe"
```

产物：

```text
dist/msm8916d-linux-arm64
dist/msm8916d-linux-armv7
dist/msm8916d-linux-amd64
dist/msm8916d-windows-amd64.exe
```

发布时建议为产物生成 `SHA256SUMS.txt` 校验文件，方便使用者核对。

运行测试：

```sh
go vet ./...
go test ./...
```

Windows 下预览界面与 API（默认监听 `127.0.0.1:80`）：

```powershell
.\dist\msm8916d-windows-amd64.exe -config "$env:TEMP\msm8916d\config.json" -state "$env:TEMP\msm8916d\state.json" -init -password "ChangeMe123"
.\dist\msm8916d-windows-amd64.exe -config "$env:TEMP\msm8916d\config.json" -state "$env:TEMP\msm8916d\state.json" -listen 127.0.0.1:80
```

前端位于 `web/static/`，是普通 HTML/CSS/JavaScript（CodeMirror 为本地 vendored 副本），
通过 `go:embed` 打进二进制，没有构建步骤。修改前端后必须重新编译 Go 程序。

---

## HTTP API

统一响应格式：

```json
{"ok": true, "data": {}}
{"ok": false, "error": "错误信息"}
```

除登录、会话和健康检查外，均需要会话 Cookie `msm8916d_session`；所有写操作还需要
`X-CSRF-Token`（值来自 `/api/session` 或登录响应的 `data.csrf`）。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health`、`/api/session` | 健康检查 / 会话与 CSRF（公开） |
| POST | `/api/login`、`/api/logout` | 登录 / 退出 |
| GET | `/api/status` | 聚合状态（并发采集） |
| GET | `/api/network` | 接口、路由、DNS |
| GET/POST | `/api/modem`、`/api/modem/connect`、`/api/modem/disconnect` | 蜂窝状态与拨号 |
| POST/DELETE | `/api/modem/apn`、`/api/modem/apn/{id}/activate`、`/api/modem/apn/{id}` | APN 管理（保存时 `activate=true` 会先保存再立即拨号，失败通过 `connect_error` 返回） |
| POST | `/api/modem/modes`、`/api/modem/scan`、`/api/modem/register`、`/api/modem/ussd`、`/api/modem/pin`、`/api/modem/reset`、`/api/modem/flight` | 网络模式、运营商、USSD、PIN/PUK、模块重置、飞行模式 |
| GET/POST/DELETE | `/api/sms`、`/api/sms/{id}`、`/api/sms/send`、`/api/sms/read` | 短信（`DELETE /api/sms?confirm=yes` 删除全部）；转发配置 `GET/POST /api/sms/forward`、测试 `POST /api/sms/forward/test` |
| GET/POST | `/api/wifi`、`/api/wifi/scan`、`/api/wifi/restart`、`/api/wifi/stop` | 热点与扫描 |
| GET/POST | `/api/bridge`、`/api/bridge/enable`、`/api/bridge/disable`、`/api/bridge/scan`、`/api/bridge/portal` | 网络共享；`portal` 检测网页认证页面 |
| GET/POST | `/api/clients`、`/api/clients/block`、`/api/clients/unblock`、`/api/clients/rename`、`/api/clients/forget` | 客户端 |
| GET/POST | `/api/lan` | 局域网 / DHCP |
| GET/POST | `/api/traffic`、`/api/traffic/reset`、`/api/traffic/lifetime`、`/api/traffic/unblock` | 流量与配额 |
| GET/POST | `/api/vpn`、`/api/vpn/node`、`/api/vpn/node/adopt`、`/api/vpn/node/get`、`/api/vpn/node/update`、`/api/vpn/node/delete`、`/api/vpn/node/select`、`/api/vpn/control`、`/api/vpn/certfix`、`/api/vpn/test`、`/api/vpn/config`、`/api/vpn/geo/sync`、`GET /api/vpn/geo/status`、`GET/POST /api/vpn/raw`、`GET /api/vpn/logs` | VPN：节点管理、启停、证书修复、测试、设置、geo 同步、原始配置、日志 |
| GET/POST | `/api/frpc`、`/api/frpc/config`、`/api/system/frpc/restart`、`/api/system/frpc-log` | FRPC 状态、TOML 配置、重启、日志 |
| GET/POST | `/api/system`、`/api/system/logs`、`/api/system/leds`、`/api/system/led`、`/api/system/led-control`、`/api/system/password`、`/api/system/language`、`/api/system/admin-user`、`/api/system/session-hours`、`/api/system/reboot`、`/api/system/poweroff`、`/api/system/factory-reset`、`/api/system/ping`、`/api/system/dns` | 系统信息、日志、LED、管理账号、电源操作、诊断 |
| GET | `/api/config` | 导出配置（不含密码散列） |

---

## 目录结构

```text
cmd/msm8916d/          程序入口与命令行
internal/auth          密码散列、会话、登录限流
internal/buildinfo     版本信息注入（构建时 -X 写入）
internal/config        配置模型、校验、原子保存
internal/netutil       网络/地址校验工具
internal/parse         mmcli/nmcli/iw/hostapd/dnsmasq/df 输出解析
internal/run           外部命令执行、超时与输出解码
internal/server        HTTP 路由、鉴权、CSRF、静态资源
internal/state         持久化运行状态
internal/svc           业务实现（蜂窝/热点/共享/客户端/流量/短信/VPN/透明代理/系统）
internal/sysinfo       /proc、/sys 系统信息采集
web/embed.go           go:embed 静态资源入口
web/static             内嵌前端（index/style/i18n/pages/app + vendored CodeMirror）
deploy                 systemd 单元、安装/卸载脚本、v2ray 运行脚本
firmware/modem-m8916   M8916 基带固件（约 40 MB，不入库，--fix-firmware 使用）
dist                   构建产物
```

---

## 反馈与贡献

提交 Issue 时建议附上：

- 设备的具体型号和系统版本（`uname -a`、`cat /etc/os-release`）
- 相关日志：

  ```sh
  journalctl -u msm8916d -b --no-pager | tail -n 100
  ```

- 模块信息（如与蜂窝相关）：

  ```sh
  mmcli -L
  mmcli -m 0
  ```

- 无线能力（如与热点/共享相关）：

  ```sh
  iw list
  ```

- 复现步骤、预期结果和实际结果。

欢迎提交 Pull Request。修改前端后请重新编译并说明测试方式；涉及网络/共享/透明代理的改动
请先在真机上验证，或在 PR 中明确说明未验证的部分。

---

## 使用许可与免责声明

本项目仅用于个人设备管理与学习用途。使用前请确认当地关于热点共享、流量转发和无线电
使用的合规要求。

- 本项目不是任何设备厂商的官方产品，与厂商无关；
- 修改网络、热点、防火墙和 systemd 配置可能导致设备失联，请自行做好备份和恢复准备；
- 软件按“现状”提供，不对因使用造成的设备损坏、数据丢失或网络问题承担责任。

除仓库中另有 `LICENSE` 文件外，本项目当前未声明正式开源许可证；如需分发或商用，请先与作者确认。
