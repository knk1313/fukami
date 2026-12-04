# iPhoneに入れて使い続ける

無料のApple IDでfukamiをiPhoneに入れ、MacやXcodeを開いていなくても使い続けるための手順です。7日ごとの入れ直しは、Macで自動にできます。

## Macを閉じると動かない理由

`npm run ios`で入れたアプリは、Debugの構成でビルドされます。Debugのアプリは、開くたびにMacのMetro（JSを配る開発用のサーバー）からJSを読みます。Metroが止まっていると、アプリは画面を出せません。

Xcodeの実行ボタンで開いたときは、Xcodeがデバッガとしてアプリにつながります。この場合、Xcodeを閉じるとアプリも終わります。

Releaseの構成でビルドすると、JSはアプリの中に入ります。ホーム画面から開けば、Mac・Xcode・Metroのどれも要りません。CIのスクリーンショットも、このReleaseのアプリで撮っています。

## Macなしで開けるように入れる

準備は`npm run ios`と同じです（READMEの「動かし方」）。iPhoneをMacにつなぎ、次を実行します。入れる端末を聞かれたら、iPhoneを選びます。

```sh
npm run ios:release
```

入れた後は、Xcodeの実行ボタンではなく、ホーム画面のアイコンから開きます。7日たつと開けなくなります。自動の入れ直しを置いておけば、この手間はなくなります。自動の入れ直しは最初の1回も入れるので、この節を飛ばしてもかまいません。

## 7日で切れる理由と、自動にできる範囲

無料のApple IDで作る署名（プロビジョニングプロファイル）は、7日で切れます。切れたアプリは開けなくなります。Macで署名し直したアプリを入れ直すと、また開けます。アプリの設定などのデータは、上書きで入れ直す限り残ります。

署名と入れ直しには、Apple IDを入れたMacが要ります。GitHubにコミットするだけでiPhoneのアプリが変わる仕組みは、無料のApple IDでは作れません。そこで、Macに次の仕組みを置きます。

- 毎日8:30と21:30に、`scripts/ios/auto-update.sh`がlaunchd（macOSの定期実行の仕組み）から動く
- mainに新しいコミットがあるか、署名の残りが3日より少ないときだけ、Releaseでビルドして、Wi-Fi越しにiPhoneへ入れる。それ以外のときは、mainを取ってくるだけで終わる
- 結果は、Macの通知センターに出る

Mac・Xcode・Metroは、アプリを使う間は要りません。入れ直すときにだけ、Macがログインしたまま起きていて、iPhoneが同じWi-Fiにある必要があります。決まった時刻にMacが眠っていたら、次に起きたときに動きます。失敗しても半日後にまた試すので、期限までに5回以上の機会があります。

Xcodeの自動の署名は、前のプロファイルが切れるまで新しいものを作りません。そのため、スクリプトは残りが3日より少ないこのアプリのプロファイルを`~/.local/share/fukami-ios/old-profiles/`へ移してから、ビルドします。消さずに移すので、戻せます。

## 自動の入れ直しを置く手順

この仕組みを入れたPRがmainにマージされてから行います。

1. XcodeのSettings → Accountsに、iPhoneに入れるのに使っているApple IDが入っていることを確かめます
2. チームID（Appleが開発者ごとに付ける10文字の英数字）を調べます。次のコマンドの出力の`OU=`の後ろがチームIDです

   ```sh
   security find-certificate -c "Apple Development" -p | openssl x509 -noout -subject
   ```

3. iPhoneをUSBでつなぎ、XcodeのWindow → Devices and Simulatorsで、そのiPhoneの「Connect via network」をオンにします。USBを外しても、`xcrun devicectl list devices`にiPhoneが出ることを確かめます
4. 普段作業しているfukamiのフォルダで、mainを最新にしてから次を実行します。`--device`には、手順3の一覧に出たiPhoneの名前を書きます

   ```sh
   scripts/ios/setup-auto-update.sh --team <チームID> --device "<iPhoneの名前>"
   ```

5. 手順4の時点で、定期の実行は始まっています。最初の1回は、ターミナルで動かして確かめます。`--run-now`は、手順4で書いた設定を使います。キーチェーンの署名の鍵（Apple Developmentの証明書）を使ってよいかを聞く画面が出たら、Macのパスワードを入れて「常に許可」を選びます。こうしておくと、次からlaunchdで動かすときに止まりません

   ```sh
   scripts/ios/setup-auto-update.sh --run-now
   ```

6. 「fukamiを入れ直しました」の通知が出て、iPhoneのアプリが開けば終わりです

置いたものは次のとおりです。普段作業しているフォルダには触りません。

| 置き場所 | 中身 |
| --- | --- |
| `~/.config/fukami-ios/config.env` | チームID、入れるiPhone、ターミナルのPATH |
| `~/.local/share/fukami-ios/fukami` | 自動の入れ直しの専用のfukamiのフォルダ（git clone） |
| `~/Library/LaunchAgents/com.knk1313.fukami.auto-update.plist` | launchdの設定 |
| `~/Library/Logs/fukami-ios/auto-update.log` | 記録 |

nodeやCocoaPods（iOSの依存を入れる道具）の場所を変えたときは、手順4をもう一度実行します。`config.env`のPATHが新しくなります。外すときは`scripts/ios/setup-auto-update.sh --uninstall`を実行します。

## 失敗の知らせが出たとき

「fukamiを入れ直せませんでした」の通知が出たら、記録（`~/Library/Logs/fukami-ios/auto-update.log`）の最後を見ます。よくある原因は次のとおりです。

- iPhoneがMacと別のWi-Fiにある、または電源が切れている
- iPhoneを再起動した後で、Wi-Fi越しにつながらない。USBで一度つなぐと戻ることがあります
- XcodeのApple IDのログインが切れた。XcodeのSettings → Accountsで入れ直します

直したら`scripts/ios/setup-auto-update.sh --run-now`で入れ直せます。

## ほかのやり方

SideStoreは、iPhoneの上で署名し直すアプリです。ショートカットのオートメーションで毎日更新すれば、Macなしで7日の期限を越えられます。ただし、無料のApple IDで同時に入れておける自作アプリは3本までで、SideStore自身がそのうち1本を使います。mobile-foundation（自作アプリ3本で共通に使う部品のリポジトリ）で予定している3本とは合いません。最初にMacとUSBでペアリングのファイルを作る手間もあり、新しいコミットを入れるには署名なしのアプリをどこかに置く仕組みが別に要ります。そのため、ここではMacの定期実行を選びました。

Apple Developer Program（年99ドル）に入ると、署名は1年もちます。TestFlightを使えば、コミットのたびにCIでビルドして、MacなしでiPhoneに届ける形にもできます。お金がかかるので、入る時期はmobile-foundationの`docs/distribution.md`の方針（自作アプリの4本目を作るときか、人に配る直前）に従います。

## 確かめていないこと

スクリプトはクラウドの開発環境で書き、macOSのコマンドを置き換えた偽物で流れだけを確かめました。実際のMacとiPhoneでは、まだ動かしていません。次の3点は、実機で確かめるまで分かりません。

- Xcodeを開かずに`xcodebuild -allowProvisioningUpdates`だけで、無料のApple IDの新しいプロファイルが作られるか
- iPhoneにロックがかかっている間も、Wi-Fi越しに入れられるか
- launchdから動かしたときに、`npm ci`が非公開のmobile-foundationをGitHubから読めるか（ターミナルのgitのログインが使われるか）
