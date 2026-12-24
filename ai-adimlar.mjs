// Fiziksel yapay zekâ istasyonu: önüne yürü, E'ye bas, çalışırken görüntü al.
// Kullanım: node cdp.mjs .shots ai-adimlar.mjs
export default async ({ ev, shot, key, sleep }) => {
  for (let i = 0; i < 160; i++) {
    if (await ev(`document.getElementById('app')?.dataset.loaded === '1'`)) break;
    await sleep(500);
  }
  await sleep(1500);
  await ev(`inspect.walk(-2.45, 0.8, 90); true`);
  await sleep(1500);
  await shot('30-istasyon-onu');
  await key('KeyE', 'e');
  let last = '';
  for (let k = 0; k < 90; k++) {
    await sleep(1000);
    const s = await ev(`JSON.stringify(ai.state())`);
    const st = JSON.parse(s);
    const tag = `${st.round}-${st.step}`;
    if (tag !== last) { console.log('durum', s); last = tag; }
    if ([1, 2, 4, 5, 6, 7].includes(st.step) && !(await ev(`window.__shot_${st.round}_${st.step} ? true : (window.__shot_${st.round}_${st.step} = true, false)`))) {
      if (st.round <= 2) await shot(`3${st.round}-tur-adim${st.step}`);
    }
    if (!st.running && k > 5) break;
  }
  await shot('39-bitti');
};
