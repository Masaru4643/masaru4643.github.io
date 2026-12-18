# バンプ開拓ナビ

https://masaru4643.github.io/bump-navi/

Bump の霧（未開拓マス）を、バイクで効率よく塗るための専用ナビ。

- 道路データ：OpenStreetMap（Overpass API）を端末で取得して30日キャッシュ
- 地図：MapLibre GL + OpenFreeMap
- マス：H3 解像度10（Bump の霧と同じ六角形）
- 塗れる距離：走った道から52m以内のマス中心（スクショ実測から決定。取り込むたびに自動補正）
- データ（塗り済み・霧・走行記録・ピン）は端末の中だけに保存。サーバーには送らない

iPhone は Safari で開いて「共有 → ホーム画面に追加」。
