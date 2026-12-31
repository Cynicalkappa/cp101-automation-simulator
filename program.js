/* CP-101 Program mode: user-written ladder logic that replaces the factory PLC program.
   Panel wiring, hardwired safety and the conveyor are unchanged; only the PLC scan is swapped.
   A rung is: series of blocks (cond) -> outputs. A block is parallel legs; a leg is series contacts. */
(function () {
  'use strict';

  const STORE_KEY = 'cp101-program-v1';

  // [tag, address, note, key in state.plcIn]
  const INPUTS = [
    ['Safety_OK', 'Local:1:I.Data.0', 'ON = safety relay latched', 'safetyOk'],
    ['PB_Stop', 'Local:1:I.Data.1', 'NC button: ON until pressed', 'pbStop'],
    ['PB_Start', 'Local:1:I.Data.2', 'NO button: ON while pressed', 'pbStart'],
    ['HOA_Auto', 'Local:1:I.Data.3', 'Selector in AUTO', 'hoaAuto'],
    ['HOA_Hand', 'Local:1:I.Data.4', 'Selector in HAND', 'hoaHand'],
    ['Prox_Part', 'Local:1:I.Data.5', 'PX1: ON when metal is present', 'proxPart'],
    ['PE_EndJam', 'Local:1:I.Data.6', 'PE1: ON when the beam is CLEAR', 'peEndJam'],
    ['VFD_Hlthy', 'Local:1:I.Data.7', 'ON = drive has no fault', 'vfdHealthy'],
    ['OL1_Trip', 'Local:1:I.Data.8', 'ON = overload tripped', 'ol1Tripped']
  ];
  // [tag, address, note, key in state.plcOut]
  const OUTPUTS = [
    ['Cmd_Run', 'Local:2:O.Data.0', 'Run the conveyor (CR1)', 'cmdRun'],
    ['Cmd_Divert', 'Local:2:O.Data.1', 'Fire the diverter (CR2)', 'cmdDivert'],
    ['Run_Light', 'Local:2:O.Data.2', 'Green pilot light', 'lightRun'],
    ['Fault_Light', 'Local:2:O.Data.3', 'Red pilot light', 'lightFault']
  ];
  const BITS = ['B0', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7'];
  const TIMERS = ['T1', 'T2', 'T3', 'T4'];
  const COUNTERS = ['C1', 'C2'];

  const CONTACT_TAGS = [
    ...INPUTS.map(i => i[0]), 'Spd_Lost', ...OUTPUTS.map(o => o[0]), ...BITS,
    ...TIMERS.flatMap(t => [`${t}.DN`, `${t}.TT`]), ...COUNTERS.map(c => `${c}.DN`)
  ];
  const COIL_TAGS = [...OUTPUTS.map(o => o[0]), ...BITS];
  const OUT_OPS = ['OTE', 'OTL', 'OTU', 'TON', 'TOF', 'CTU', 'RES'];
  const tagsFor = op => (op === 'TON' || op === 'TOF') ? TIMERS
    : op === 'CTU' ? COUNTERS
    : op === 'RES' ? [...TIMERS, ...COUNTERS]
    : COIL_TAGS;
  const hasPreset = op => op === 'TON' || op === 'TOF' || op === 'CTU';

  // ---------------------------------------------------------------- engine
  function newMemory() {
    const mem = { bits: {}, timers: {}, counters: {}, live: {} };
    [...OUTPUTS.map(o => o[0]), ...BITS].forEach(t => { mem.bits[t] = false; });
    TIMERS.forEach(t => { mem.timers[t] = { acc: 0, dn: false, tt: false }; });
    COUNTERS.forEach(c => { mem.counters[c] = { acc: 0, dn: false, prev: false }; });
    return mem;
  }

  function readTag(tag, mem, inputs) {
    const [name, member] = tag.split('.');
    if (member) {
      const obj = mem.timers[name] || mem.counters[name];
      return Boolean(obj && obj[member.toLowerCase()]);
    }
    return name in mem.bits ? mem.bits[name] : Boolean(inputs[name]);
  }

  const contactTrue = (c, mem, inputs) => readTag(c.tag, mem, inputs) === (c.op === 'XIC');

  // An empty leg beside other legs is an open branch, not a jumper.
  function blockTrue(block, mem, inputs) {
    if (block.every(leg => !leg.length)) return true;
    return block.some(leg => leg.length && leg.every(c => contactTrue(c, mem, inputs)));
  }

  function runOutput(o, power, mem, dtMs) {
    if (o.op === 'OTE') mem.bits[o.tag] = power;
    else if (o.op === 'OTL') { if (power) mem.bits[o.tag] = true; }
    else if (o.op === 'OTU') { if (power) mem.bits[o.tag] = false; }
    else if (o.op === 'TON') {
      const t = mem.timers[o.tag];
      t.acc = power ? Math.min(o.preset, t.acc + dtMs) : 0;
      t.dn = power && t.acc >= o.preset;
      t.tt = power && !t.dn;
    } else if (o.op === 'TOF') {
      const t = mem.timers[o.tag];
      if (power) { t.acc = 0; t.dn = true; t.tt = false; }
      else if (t.dn) {
        t.acc = Math.min(o.preset, t.acc + dtMs);
        t.dn = t.acc < o.preset;
        t.tt = t.dn;
      } else t.tt = false;
    } else if (o.op === 'CTU') {
      const c = mem.counters[o.tag];
      if (power && !c.prev) c.acc += 1;
      c.prev = power;
      c.dn = c.acc >= o.preset;
    } else if (o.op === 'RES' && power) {
      const t = mem.timers[o.tag];
      if (t) { t.acc = 0; t.dn = false; t.tt = false; }
      else { mem.counters[o.tag].acc = 0; mem.counters[o.tag].dn = false; }
    }
  }

  // One PLC scan, top rung first. `inputs` is keyed by tag name.
  function scan(program, mem, inputs, dtMs) {
    program.forEach((rung, r) => {
      let power = true;
      rung.cond.forEach((block, b) => {
        block.forEach((leg, l) => leg.forEach((c, i) => {
          mem.live[`c${r}.${b}.${l}.${i}`] = contactTrue(c, mem, inputs);
        }));
        power = blockTrue(block, mem, inputs) && power;
      });
      mem.live[`r${r}`] = power;
      rung.outs.forEach(o => runOutput(o, power, mem, dtMs));
    });
  }

  // ---------------------------------------------------------------- programs
  const xic = tag => ({ op: 'XIC', tag });
  const xio = tag => ({ op: 'XIO', tag });
  const blank = () => [{ cond: [[[xic('PB_Start')]]], outs: [{ op: 'OTE', tag: 'Cmd_Run' }] }];

  const EXAMPLES = {
    blank,
    sealin: () => [
      { cond: [[[xic('PB_Start')], [xic('Cmd_Run')]], [[xic('PB_Stop'), xic('Safety_OK'), xic('VFD_Hlthy'), xio('OL1_Trip')]]],
        outs: [{ op: 'OTE', tag: 'Cmd_Run' }] },
      { cond: [[[xic('Cmd_Run')]]], outs: [{ op: 'OTE', tag: 'Run_Light' }] }
    ],
    sorter: () => [
      ...EXAMPLES.sealin(),
      { cond: [[[xic('Prox_Part')]]], outs: [{ op: 'TOF', tag: 'T1', preset: 2000 }] },
      { cond: [[[xic('Cmd_Run')]], [[xic('T1.DN')]], [[xio('Prox_Part')]]], outs: [{ op: 'OTE', tag: 'Cmd_Divert' }] }
    ]
  };

  // Saved data may be stale or hand-edited; drop anything the engine cannot run.
  function clean(data) {
    if (!Array.isArray(data)) return null;
    const contact = c => c && (c.op === 'XIC' || c.op === 'XIO') && CONTACT_TAGS.includes(c.tag);
    const output = o => o && OUT_OPS.includes(o.op) && tagsFor(o.op).includes(o.tag) &&
      (!hasPreset(o.op) || Number.isFinite(o.preset));
    try {
      return data.map(rung => ({
        cond: rung.cond.map(block => block.map(leg => leg.filter(contact))),
        outs: rung.outs.filter(output)
      }));
    } catch (_) { return null; }
  }

  function load() {
    try { return clean(JSON.parse(localStorage.getItem(STORE_KEY))) || blank(); }
    catch (_) { return blank(); }
  }

  let program = load();
  let memory = newMemory();
  let root = null;

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(program)); } catch (_) { /* storage full or blocked */ }
  }

  // ---------------------------------------------------------------- editor
  const opts = (list, sel) => list.map(v => `<option value="${v}"${v === sel ? ' selected' : ''}>${v}</option>`).join('');
  const btn = (act, path, text, label) =>
    `<button type="button" class="ld-btn" data-act="${act}" data-path="${path}" aria-label="${label}" title="${label}">${text}</button>`;

  function contactHtml(c, path) {
    return `<div class="ld-el" data-live="c${path}">
      <div class="ld-el-top">
        <button type="button" class="ld-sym mono" data-act="toggle" data-path="${path}" title="Switch XIC / XIO">${c.op === 'XIC' ? '] [' : ']/['} ${c.op}</button>
        ${btn('del-contact', path, '×', 'Delete contact')}
      </div>
      <select class="ld-sel" data-field="tag" data-path="${path}" aria-label="Contact tag">${opts(CONTACT_TAGS, c.tag)}</select>
    </div>`;
  }

  function outputHtml(o, r, i) {
    const path = `${r}.${i}`;
    return `<div class="ld-el ld-out" data-live="r${r}">
      <div class="ld-el-top">
        <select class="ld-sel mono" data-field="outop" data-path="${path}" aria-label="Output instruction">${opts(OUT_OPS, o.op)}</select>
        ${btn('del-output', path, '×', 'Delete output')}
      </div>
      <select class="ld-sel" data-field="outtag" data-path="${path}" aria-label="Output tag">${opts(tagsFor(o.op), o.tag)}</select>
      ${hasPreset(o.op) ? `<label class="ld-pre">PRE <input type="number" class="ld-num mono" data-field="preset" data-path="${path}" value="${o.preset}" min="0" step="${o.op === 'CTU' ? 1 : 100}">${o.op === 'CTU' ? '' : 'ms'}</label>
      <span class="ld-acc mono" data-acc="${o.tag}"></span>` : ''}
    </div>`;
  }

  function rungHtml(rung, r) {
    const blocks = rung.cond.map((block, b) => `<div class="ld-block">
      ${block.map((leg, l) => `<div class="ld-leg">
        ${leg.map((c, i) => contactHtml(c, `${r}.${b}.${l}.${i}`)).join('')}
        ${btn('add-series', `${r}.${b}.${l}`, '+', 'Add a contact in series here')}
      </div>`).join('')}
      ${btn('add-branch', `${r}.${b}`, '+ branch (OR)', 'Add a parallel branch')}
    </div>`).join('');

    return `<div class="ld-rung">
      <div class="ld-head"><span class="mono">Rung ${r}</span>
        <span>${btn('up', `${r}`, '↑', 'Move rung up')}${btn('del-rung', `${r}`, 'Delete', 'Delete rung')}</span></div>
      <div class="ld-row">
        <div class="ld-rail"></div>
        ${blocks}
        ${btn('add-block', `${r}`, '+ AND', 'Add another block in series')}
        <div class="ld-wire" data-live="r${r}"></div>
        <div class="ld-outs">${rung.outs.map((o, i) => outputHtml(o, r, i)).join('')}${btn('add-output', `${r}`, '+ output', 'Add an output')}</div>
        <div class="ld-rail"></div>
      </div>
    </div>`;
  }

  function warnings() {
    const count = {};
    program.forEach(r => r.outs.forEach(o => { if (o.op === 'OTE') count[o.tag] = (count[o.tag] || 0) + 1; }));
    return Object.keys(count).filter(t => count[t] > 1)
      .map(t => `${t} has ${count[t]} OTE coils. The lowest rung wins.`).join(' ');
  }

  function render() {
    if (!root) return;
    root.innerHTML = program.map(rungHtml).join('') +
      `<div class="ld-foot">${btn('add-rung', '', '+ Add rung', 'Add a rung')}<span class="ld-warn">${warnings()}</span></div>`;
  }

  // Edits restart the program so no latch or timer survives from the old logic.
  function commit() {
    memory = newMemory();
    save();
    render();
  }

  function onClick(e) {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const [r, b, l, i] = (el.dataset.path || '').split('.').map(Number);
    const rung = program[r];
    switch (el.dataset.act) {
      case 'toggle': { const c = rung.cond[b][l][i]; c.op = c.op === 'XIC' ? 'XIO' : 'XIC'; break; }
      case 'del-contact': {
        const block = rung.cond[b];
        block[l].splice(i, 1);
        if (!block[l].length) block.splice(l, 1);
        if (!block.length) rung.cond.splice(b, 1);
        break;
      }
      case 'add-series': rung.cond[b][l].push(xic('PB_Start')); break;
      case 'add-branch': rung.cond[b].push([xic('Cmd_Run')]); break;
      case 'add-block': rung.cond.push([[xic('PB_Stop')]]); break;
      case 'add-output': rung.outs.push({ op: 'OTE', tag: 'B0' }); break;
      case 'del-output': rung.outs.splice(b, 1); break;
      case 'add-rung': program.push({ cond: [], outs: [{ op: 'OTE', tag: 'B0' }] }); break;
      case 'del-rung': program.splice(r, 1); break;
      case 'up': if (r > 0) program.splice(r - 1, 2, program[r], program[r - 1]); break;
      default: return;
    }
    commit();
  }

  function onChange(e) {
    const el = e.target.closest('[data-field]');
    if (!el) return;
    const [r, b, l, i] = el.dataset.path.split('.').map(Number);
    const field = el.dataset.field;
    if (field === 'tag') program[r].cond[b][l][i].tag = el.value;
    else {
      const o = program[r].outs[b];
      if (field === 'outtag') o.tag = el.value;
      else if (field === 'preset') o.preset = Math.max(0, Math.round(Number(el.value) || 0));
      else {
        o.op = el.value;
        if (!tagsFor(o.op).includes(o.tag)) o.tag = tagsFor(o.op)[0];
        if (hasPreset(o.op)) o.preset = o.op === 'CTU' ? 5 : 1000;
        else delete o.preset;
      }
    }
    commit();
  }

  // Repaints power flow without rebuilding, so an open dropdown stays open.
  function refresh(running) {
    if (!root) return;
    root.querySelectorAll('[data-live]').forEach(el => {
      el.classList.toggle('ld-on', running && Boolean(memory.live[el.dataset.live]));
    });
    root.querySelectorAll('[data-acc]').forEach(el => {
      const name = el.dataset.acc;
      const obj = memory.timers[name] || memory.counters[name];
      el.textContent = `ACC ${Math.round(obj.acc)}${obj.dn ? ' • DN' : ''}`;
    });
  }

  window.LadderLab = {
    INPUTS, OUTPUTS, EXAMPLES, newMemory, scan, clean,
    mount(el) {
      root = el;
      root.addEventListener('click', onClick);
      root.addEventListener('change', onChange);
      render();
    },
    loadExample(name) { program = EXAMPLES[name](); commit(); },
    reset() { memory = newMemory(); },
    // Called by the simulator each tick with its own plcIn / plcOut objects.
    run(plcIn, speedLost, plcOut, dtMs) {
      const inputs = { Spd_Lost: speedLost };
      INPUTS.forEach(([tag, , , key]) => { inputs[tag] = plcIn[key]; });
      scan(program, memory, inputs, dtMs);
      OUTPUTS.forEach(([tag, , , key]) => { plcOut[key] = memory.bits[tag]; });
    },
    refresh
  };
})();
