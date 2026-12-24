// Robot sergisi: genel görünüm, fanusa giriş, parça seçme ve ayırma, hareket, kabin.
// Kullanım: node cdp.mjs .shots robot-adimlar.mjs
export default async ({ ev, shot, sleep }) => {
  for (let i = 0; i < 120; i++) {
    if (await ev(`document.getElementById('app')?.dataset.loaded === '1'`)) break;
    await sleep(500);
  }
  await sleep(1500);
  const step = async (name, js, wait = 2500) => {
    if (js) await ev(`${js};true`);
    await sleep(600);
    await ev(`inspect.skip();true`);
    await sleep(wait);
    await shot(name);
  };
  await step('10-genel', '');
  await step('11-staubli', 'inspect.enter(0)', 3000);
  await step('12-dirsek-secili', `inspect.part('dirsek')`);
  await step('13-dirsek-ayrik', `inspect.part('dirsek')`, 4000);
  await step('14-dirsek-motor', `inspect.comp('motor')`, 1500);
  await step('15-hareket', `inspect.move(2, 60)`, 2500);
  await step('16-staubli-hepsi', `inspect.all()`, 3500);
  await step('17-kabin', `inspect.all();inspect.cab(null)`, 4000);
  await step('18-cobot', 'inspect.enter(1)', 3000);
  await step('19-cobot-dirsek', `inspect.part('onkol');inspect.part('onkol')`, 4000);
  await step('20-cobot-hepsi', `inspect.all()`, 3500);
  console.log(await ev(`JSON.stringify(exhibits.map(e=>e.sims.map(s=>+s.q.toFixed(3))))`));
};
