// Robot beceri kütüphanesi: ekranın önüne yürü, E ile aç, altı prosesi çalıştır, görüntü al.
// Kullanım: node cdp.mjs .shots lib-adimlar.mjs   (yalnız biri: LIB_PROC=assembly)
export default async ({ ev, shot, key, sleep }) => {
  for (let i = 0; i < 160; i++) {
    if (await ev(`document.getElementById('app')?.dataset.loaded === '1'`)) break;
    await sleep(500);
  }
  await sleep(1200);
  await ev(`inspect.walk(-1.2, 2.6, -65); true`);
  await sleep(1200);
  await shot('40-oda-kiosk');
  await ev(`inspect.walk(1.8, -0.55, -70); true`);
  await sleep(1200);
  await shot('41-kiosk-onu');
  await key('KeyE', 'e');
  for (let i = 0; i < 60; i++) { if (await ev(`!!(lib.state()?.loaded)`)) break; await sleep(500); }
  await sleep(1500);
  await shot('42-kutuphane');
  const only = process.env.LIB_PROC;
  const procs = only ? [only] : ['sorting', 'assembly', 'testing', 'quality', 'learning', 'tending'];
  for (const [n, p] of procs.entries()) {
    await ev(`lib.proc('${p}'); true`);
    await sleep(1500);
    await shot(`5${n}-${p}-hazir`);
    await ev(`lib.run(); true`);
    let last = '', lastNow = '', shots = 0;
    for (let k = 0; k < 400; k++) {
      await sleep(500);
      const st = JSON.parse(await ev(`JSON.stringify(lib.state())`));
      const tag = `${st.cycle}-${st.active}`;
      if (st.now !== lastNow) { console.log(p, 'döngü', st.cycle, st.skill, '|', st.now); lastNow = st.now; }
      if (tag !== last) {
        last = tag;
        if (st.cycle === 1 && shots < 7) { await sleep(900); await shot(`5${n}-${p}-${String(++shots)}-${st.skill}`); }
      }
      if (p === 'assembly' && st.cycle === 2 && st.skill === 'recognize' && !(await ev(`window.__nudge ? true : (window.__nudge = true, false)`))) {
        console.log(await ev(`lib.act('nudge')`));
      }
      if (p === 'testing' && st.cycle === 1 && st.skill === 'test' && !(await ev(`window.__fail ? true : (window.__fail = true, false)`))) {
        console.log(await ev(`lib.act('fail')`));
      }
      if (p === 'assembly' && st.skill === 'insert' && !(await ev(`window.__ins${st.cycle} ? true : (window.__ins${st.cycle} = true, false)`))) {
        await sleep(2500);
        await shot(`5${n}-${p}-takma-${st.cycle}`);
      }
      if (!st.running && k > 4) break;
    }
    const st = JSON.parse(await ev(`JSON.stringify(lib.state())`));
    console.log(p, 'SON', JSON.stringify(st.stats), st.filled, '|', st.now);
    await shot(`5${n}-${p}-bitti`);
  }
};
