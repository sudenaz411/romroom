# Stäubli TX2-60 modeli

- Kaynak: ROS-Industrial `staubli_experimental` deposu, `kinetic-devel` dalı
  (https://github.com/ros-industrial/staubli_experimental).
  - Gövde ağları (`base_link`, `link_1` ... `link_4`): `staubli_tx2_60_support/meshes/tx2_60/visual/`
  - Bilek ağları (`link_5`, `link_6`): `staubli_tx60_support/meshes/tx60/visual/`. TX2-60'ın URDF'i de bunları kullanıyor.
  - Eklem ölçüleri ve sınırları: `staubli_tx2_60_support/urdf/tx2_60_macro.xacro` (`source/` klasöründe).
- Lisans: Apache License 2.0 (`LICENSE.txt`, `source/package.xml`).
- Yapılan değişiklikler: STL dosyaları değiştirilmedi. Tarayıcıda yüklenirken normaller 35° kırılma açısıyla yeniden hesaplanıyor,
  renkler kodda veriliyor (sarı gövde, gri bilek). İçteki eklem modülleri, takım değiştirici ve tutucu bu projede kodla çizildi
  (temsili; Stäubli'nin gerçek iç parçaları değil).
- Kullanılmayan: kullanıcının indirdiği `Staubli-TX2-60.robot` (RoboDK biçimi). Kapalı, sıkıştırılmış bir biçim ve yeniden dağıtma
  izni yok; bu yüzden projeye konmadı.

Stäubli ve TX2 adları Stäubli International AG'nin markalarıdır. Bu proje Stäubli ile bağlantılı değildir.
