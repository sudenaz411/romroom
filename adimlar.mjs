// Kamerayı birkaç noktaya koyup ekran görüntüsü alır (oda).
const VIEWS = [
  { name: '01-on', pos: [0.46, 1.95, 5.4], look: [0, 1.25, -1.15] },         // referans 1: girişten
  { name: '02-sol-kose', pos: [-3.68, 1.95, 3.33], look: [0.92, 1.15, -2.07] }, // referans 2: sol ön köşeden
];

export default async ({ ev, shot, sleep }) => {
  for (let i = 0; i < 120; i++) {
    if (await ev(`document.getElementById('app')?.dataset.loaded === '1'`)) break;
    await sleep(500);
  }
  await sleep(1500);
  for (const v of VIEWS) {
    await ev(`inspect.view([${v.pos}],[${v.look}]);true`);
    await sleep(1500);
    await shot(v.name);
  }
};
