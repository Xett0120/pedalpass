#pragma once

const char SERVO_BENCH_PAGE[] PROGMEM = R"servo(
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PedalPass Servo Calibration</title>
<style>
  body{font:16px system-ui,sans-serif;margin:0;background:#eef2f6;color:#182530}
  main{max-width:720px;margin:auto;padding:28px 16px}fieldset{background:white;border:1px solid #bac6d1;border-radius:12px;margin:20px 0;padding:18px}
  legend{font-weight:700}label.angle{display:grid;grid-template-columns:1fr auto;gap:6px;margin-bottom:14px}input[type=range]{grid-column:1/-1;width:100%;margin:0}
  label.timing{display:flex;gap:8px;align-items:center;justify-content:space-between;margin:12px 0}input[type=number]{width:6em}
  button{font:inherit;padding:8px 12px;margin:4px;border:1px solid #607183;border-radius:8px;background:white;color:inherit;cursor:pointer}
  button:disabled{opacity:.45;cursor:default}button.primary{background:#145c75;color:white}output{font-variant-numeric:tabular-nums}
</style>
<main>
  <h1>Servo Calibration</h1>
  <p id="lock"></p>
  <p>Use an unloaded bench lock. After raising the pin, verify it clears the gear. Verify the shackle has settled before engaging the pin. This lock uses timing without position sensors.</p>
  <fieldset id="settings" disabled>
    <legend>Angles and timing</legend>
    <div id="controls"></div>
    <label><input type="checkbox" id="pinWhenOpen"> Engage pin at the open position after confirming the notch aligns</label>
    <p><button id="save">Save draft</button><button class="primary" data-action="stage">Upload for bench test</button><button id="restore">Load active settings</button></p>
  </fieldset>
  <fieldset id="bench" disabled>
    <legend>Bench test</legend>
    <button data-action="raise">Raise pin</button>
    <button data-action="open">Move shackle open</button>
    <button data-action="close">Move shackle closed</button>
    <button data-action="engage">Engage pin</button>
    <button class="primary" data-action="apply">Apply to lock</button>
  </fieldset>
  <p id="status" role="status">Reading settings…</p>
</main>
<script>
  const el = id => document.getElementById(id);
  const fields = [
    ['open','Shackle open',0,540,'°'], ['closed','Shackle closed',0,540,'°'],
    ['raised','Pin raised',0,180,'°'], ['engaged','Pin engaged',0,180,'°'],
    ['raiseMs','Pin raise time (ms)',300,3000], ['shackleMs','Shackle travel time (ms)',500,3000],
    ['engageMs','Pin engage time (ms)',300,3000],
  ];
  el('controls').innerHTML = fields.map(([id,label,min,max,unit]) => unit
    ? `<label class="angle" for="${id}">${label}<output id="${id}Value"></output><input id="${id}" type="range" min="${min}" max="${max}"></label>`
    : `<label class="timing" for="${id}">${label}<input id="${id}" type="number" min="${min}" max="${max}" required></label>`).join('');
  const settingInputs = [...fields.map(([id]) => el(id)), el('pinWhenOpen')];
  const buttons = [...document.querySelectorAll('[data-action]')];
  let current;
  let busy = false;

  function render() {
    el('settings').disabled = busy || !current;
    el('bench').disabled = busy || !current?.staged;
    for (const [id,,,,unit] of fields) if (unit) el(id + 'Value').textContent = el(id).value + unit;
    if (!current) return;
    const stagedMatches = settingInputs.every(input => Number(input.type === 'checkbox' ? input.checked : input.value) === current[input.id]);
    for (const button of buttons) {
      switch (button.dataset.action) {
        case 'open': case 'close': button.disabled = !stagedMatches || current.step !== 1; break;
        case 'engage': button.disabled = !stagedMatches || (current.step !== 3 && !(current.step === 2 && current.pinWhenOpen)); break;
        case 'apply': button.disabled = !stagedMatches || current.step !== 5 || !current.openTested; break;
        case 'raise': button.disabled = !stagedMatches; break;
      }
    }
  }

  function populate(settings) {
    for (const [id] of fields) el(id).value = settings[id];
    el('pinWhenOpen').checked = Boolean(settings.pinWhenOpen);
  }

  async function exchange(action, loadActive = false) {
    busy = true;
    render();
    try {
      const params = new URLSearchParams({action, bike: current?.bike});
      for (const [id] of fields) params.set(id, el(id).value);
      params.set('pinWhenOpen', el('pinWhenOpen').checked ? '1' : '0');
      const response = action ? await fetch('/servo/settings', {method:'POST', headers:{'X-Servo-Bench':'1'}, body:params})
        : await fetch('/servo/settings' + (loadActive ? '?active=1' : ''), {cache:'no-store'});
      if (!response.ok) throw Error(await response.text());
      const settings = await response.json();
      const firstLoad = !current;
      current = settings;
      el('lock').textContent = 'Connected lock: ' + current.bike;
      if (!action) populate(settings);
      if (firstLoad && !current.staged) {
        try {
          const draft = JSON.parse(localStorage.getItem('servo-draft-540-' + current.bike));
          if (draft) populate(draft);
        } catch {}
      }
      el('status').textContent = action === 'apply' ? 'Calibration saved to the lock. Maintenance ended.'
        : settings.staged ? 'Bench mode. Last step: ' + ['Settings uploaded','Pin raised','Shackle open','Shackle closed','Pin engaged at open','Pin engaged at closed'][settings.step]
        : settings.maintenance ? 'Maintenance is active. Upload and test settings to finish.' : 'Active settings loaded.';
    } catch (error) {
      el('status').textContent = error.message;
    } finally { busy = false; render(); }
  }

  for (const input of settingInputs) input.addEventListener('input', render);
  for (const button of buttons) button.onclick = () => {
    const action = button.dataset.action;
    const check = {open:'Confirm the pin is fully clear of the gear.', close:'Confirm the pin is fully clear of the gear.',
      engage:'Confirm the shackle is stationary and the pin aligns with the notch.',
      apply:'Confirm you bench-tested both directions and the lock is closed with its pin securely engaged.'}[action];
    if (!check || confirm(check)) exchange(action);
  };
  el('restore').onclick = () => exchange('', true);
  el('save').onclick = () => {
    const draft = Object.fromEntries(settingInputs.map(input => [input.id, input.type === 'checkbox' ? Number(input.checked) : Number(input.value)]));
    try {
      localStorage.setItem('servo-draft-540-' + current.bike, JSON.stringify(draft));
      el('status').textContent = 'Draft saved in this browser for ' + current.bike + '.';
    } catch { el('status').textContent = 'This browser could not save the draft.'; }
  };
  exchange('');
</script>
</html>
)servo";
