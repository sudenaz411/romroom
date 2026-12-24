# Nasıl açılır

1. Bir kez: `npm install`
2. `npm run dev`
3. Terminalde yazan adresi tarayıcıda aç (genelde http://localhost:5174/).

## Kontroller

- Yürü: W A S D ya da oklar (Shift ile hızlı). Fareyle sürükle: etrafına bak. Tekerlek: ileri, geri.
- Bir robota ya da kabine tıkla: kamera oraya uçar; orada sürükleyince etrafında döner, tekerlek yaklaştırır. Yürüme tuşuna basınca yeniden yürürsün.
  Alttaki robot adlarıyla da geçilir.
- Robotta bir parçaya dokun: parça parlar, adı ve görevi sağda çıkar, içindeki eklem modülü röntgenle görünür.
  Aynı parçaya (ya da içindeki modüle) bir daha dokun: parça ayrılır, modül dışarı çıkıp motor, fren, redüktör, rulman,
  enkoder (cobotta sürücü kartı da) olarak açılır. Bileşenlerden birine dokununca nasıl çalıştığı yazar.
- Soldaki listeden de seçilir: robot kolu, uç ekipmanı ve kontrol kabini.
- Kabine dokun: kapak açılır, kartlar öne çıkar.
- Alt çubuk: "Hepsini ayır", "Seçili parçayı ayır", "Genel görünüm" (Esc de aynı işi yapar), "▶ Çalıştır", "İçini göster".
- "▶ Çalıştır": güç gelir, frenler açılır, cobot parçayı alıp öbür yana bırakır, Stäubli üç kaba dozlama yapar; sonra hazır konuma
  dönüp frenleri kapatır. Sağ üstte adımlar ve o an ne olduğu, kolda her eklemin açısı yazar; "İçini göster" açıkken motorlar,
  redüktörler ve frenler kolun içinde çalışırken görünür.
- Sol alt: eklemi seç, hedef açıyı ayarla, "Gönder". Fren açılır, motor döner, redüktör hareketi kola aktarır;
  kabinden ekleme giden komut camgöbeği, enkoderden dönen ölçüm turuncu noktalarla akar. Sağ alttaki grafik hedefi,
  ölçülen açıyı, hatayı ve akımı gösterir. "Dış kuvvet" kola bir süre bastırır: hata oluşur, yazılım düzeltir.

## Ekran görüntüsü (Claude'un kontrol için kullandığı)

Dev sunucusu açıkken: `npm run shot` (oda) ya da `npm run shot:robot` (robot sergisi). Resimler `.shots/` klasörüne kaydedilir.
Bilgisayarda Microsoft Edge kurulu olmalı.
