import type { ProcInfo } from "./content-lib";

// "Saha Ekipmanları" sekmesinin metinleri
export const EQ_KEYS = ["sensor", "io", "switch", "plc", "camera", "conv", "grip", "hmi"] as const;
export type Eq = (typeof EQ_KEYS)[number];
export type Grip = "elektrikli" | "pnomatik";
export type EqInfo = { name: string; tag: string; what: string; here: string; link: string; makers: string };

export const EQS: Record<Eq, EqInfo> = {
  sensor: {
    name: "Parça sensörü", tag: "Sensör",
    what: "Önünden bir şey geçip geçmediğini anlar. Işık demeti kesilince “parça var” der.",
    here: "Bandın sonunda durur. Parça demeti kesince çıkışı 24 V olur ve her şey bununla başlar.",
    link: "Tek kabloyla I/O kutusuna (24 V)", makers: "SICK, Omron, ifm, Keyence",
  },
  io: {
    name: "Uzak I/O kutusu", tag: "I/O kutusu",
    what: "Sahadaki sensör ve vana kablolarını toplar, tek ağ kablosuyla PLC'ye taşır.",
    here: "Sensörün 24 V sinyalini 1 numaralı girişten alıp ağ mesajına çevirir. Pnömatik tutucunun vanasını da o açar.",
    link: "Sensör ve vana (24 V), switch (Ethernet)", makers: "Siemens, Beckhoff, WAGO, Balluff",
  },
  switch: {
    name: "Endüstriyel Ethernet anahtarı", tag: "Switch",
    what: "Cihazları aynı ağda buluşturur, her mesajı doğru cihaza iletir. Ev tipinden farkı sıcağa, titreşime ve elektrik gürültüsüne dayanmasıdır.",
    here: "PLC, robot, kamera, HMI, I/O kutusu ve dönüştürücü buraya bağlı.",
    link: "Bütün ağ cihazları (Ethernet)", makers: "Moxa, Siemens, Phoenix Contact, Hirschmann",
  },
  plc: {
    name: "PLC", tag: "PLC",
    what: "Hücrenin karar vericisi. Girişleri okur, programını işler, çıkışları yazar; bunu saniyede yüzlerce kez yapar.",
    here: "“Parça var, robot hazır, tutucu boş” ise robot çevrimini başlatır. Kavrama bilgisi gelmeden devam ettirmez.",
    link: "Switch üzerinden herkese (Ethernet)", makers: "Siemens, Beckhoff, Rockwell, Omron, Mitsubishi",
  },
  camera: {
    name: "Endüstriyel kamera", tag: "Kamera",
    what: "Parçanın nerede olduğunu görüntüden bulur. Sensör yalnız “var” der, kamera “şurada” der.",
    here: "PLC isteyince fotoğraf çeker, parçanın konumu milimetre olarak robota gider.",
    link: "Switch (Ethernet)", makers: "Cognex, Basler, Keyence, Hikrobot",
  },
  conv: {
    name: "Seri–Ethernet dönüştürücü", tag: "Dönüştürücü",
    what: "Ethernet'i olmayan, seri hat (RS-485) konuşan cihazları ağa bağlar.",
    here: "Elektrikli tutucu RS-485 konuşur. Bu kutu komutu ve cevabı iki dil arasında çevirir.",
    link: "Tutucu (RS-485), switch (Ethernet)", makers: "Moxa, Advantech, HMS Anybus",
  },
  grip: {
    name: "Tutucu", tag: "Tutucu",
    what: "Robotun eli: parçayı kavrar, taşır, bırakır.",
    here: "", link: "", makers: "",
  },
  hmi: {
    name: "HMI (operatör ekranı)", tag: "HMI",
    what: "İnsan ile makinenin konuştuğu ekran: durum, sayaç, alarm ve başlat / durdur.",
    here: "PLC'den gelen durumu gösterir. Sinyal gelmezse nereye bakılacağını yazar.",
    link: "Switch (Ethernet)", makers: "Siemens, Weintek, Pro-face, Beijer",
  },
};
export const GRIPS: Record<Grip, Pick<EqInfo, "here" | "link" | "makers"> & { name: string }> = {
  elektrikli: {
    name: "Elektrikli tutucu",
    here: "Motorludur: açıklığı ve kuvveti ayarlanır. Kavrayınca “parça var, 34 mm” diye ayrıntılı cevap verir.",
    link: "Seri–Ethernet dönüştürücü (RS-485)", makers: "Robotiq, OnRobot, SCHUNK",
  },
  pnomatik: {
    name: "Pnömatik tutucu",
    here: "Basınçlı havayla çalışır: hızlı ve ucuzdur, ama yalnız açılır ya da kapanır. Kavradığını üstündeki küçük sensör bildirir.",
    link: "Vana (hava), I/O kutusu (24 V)", makers: "Festo, SMC, SCHUNK",
  },
};
// kablo türleri: [renk, ad]
export const KINDS = {
  v24: ["#ffb52e", "24 V sinyal"], eth: ["#35d6ff", "Ethernet"], rs: ["#ff6fe0", "RS-485 seri"], air: ["#d8f0ff", "Basınçlı hava"],
} as const;
export type Kind = keyof typeof KINDS;

export const STEPS = [
  "Parça bantta gelir",
  "Sensör parçayı görür",
  "Sinyal I/O kutusuna gider",
  "I/O kutusu PLC'ye bildirir",
  "PLC robot çevrimini başlatır",
  "Kamera parçanın yerini bulur",
  "Tutucuya “kapan” komutu gider",
  "“Kavradım” bilgisi PLC'ye döner",
  "Robot parçayı kutuya koyar",
  "HMI güncellenir",
];
export const FIELD_NOTE = "Sinyaller benzetimdir ve görülebilsin diye yavaşlatıldı; gerçekte milisaniyeler sürer. Kamera ise parçayı gerçekten görüntüden bulur.";
export const FIELD_PROC: ProcInfo = {
  en: "Field Equipment", tr: "Saha ekipmanları", short: "Field", team: "Otomasyon ekibi",
  what: "Hücredeki bir cihaza tıkla: ne işe yaradığını görürsün.",
  flow: [], needs: { veri: [], egitim: [], entegrasyon: [] },
  acts: [
    { key: "grip", label: "Tutucuyu değiştir: elektrikli / pnömatik" },
    { key: "wire", label: "Sensör kablosunu çıkar / tak" },
    { key: "slip", label: "Sonraki kavrama boşa çıksın" },
  ],
};
