(() => {
  'use strict';

  const PEER_CONFIG = {
    debug: 1,
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' }
      ]
    }
  };

  let deferredInstallPrompt = null;
  let peer = null;
  let connection = null;
  let roomCode = '';
  let isHost = false;
  let modal = null;
  let statusNode = null;

  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const qs = (sel, root = document) => root.querySelector(sel);
  const buttons = () => [...document.querySelectorAll('button')];
  const buttonByText = (text) => buttons().find((b) => b.textContent.trim().includes(text));
  const setStatus = (text, type = 'info') => {
    if (!statusNode) return;
    statusNode.textContent = text;
    statusNode.dataset.type = type;
  };
  const randomCode = () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 5; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
    return code;
  };
  const copy = async (value) => {
    try { await navigator.clipboard.writeText(value); return true; }
    catch { const ta = document.createElement('textarea'); ta.value = value; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; }
  };
  const cleanupPeer = () => {
    try { connection?.close(); peer?.destroy(); } catch {}
    connection = null; peer = null; roomCode = ''; isHost = false;
  };
  const closeModal = () => { cleanupPeer(); modal?.remove(); modal = null; statusNode = null; };
  const showIOSHelp = () => {
    setStatus('No iPhone/iPad: toque em Compartilhar → Adicionar à Tela de Início.', 'success');
  };

  function installGame() {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      deferredInstallPrompt.userChoice.finally(() => { deferredInstallPrompt = null; });
    } else if (isIOS) showIOSHelp();
    else setStatus('Use o ícone de instalação na barra do navegador para adicionar o jogo.', 'info');
  }

  function addModalStyles() {
    if (document.getElementById('ac-online-style')) return;
    const style = document.createElement('style'); style.id = 'ac-online-style';
    style.textContent = `
      #ac-online-modal{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(5,3,14,.82);font-family:inherit}
      #ac-online-card{width:min(430px,100%);border:2px solid #09090d;border-radius:14px;background:linear-gradient(145deg,#241844,#120c1c);box-shadow:6px 6px 0 #09090d;color:#fff;padding:22px}
      #ac-online-card h2{margin:0 0 6px;color:#fcd34d;font-size:21px;font-weight:900;text-transform:uppercase;letter-spacing:.04em}
      #ac-online-card p{margin:7px 0;color:#d6d3d1;font-size:12px;line-height:1.45}
      #ac-online-card .ac-row{display:flex;gap:8px;margin-top:14px}
      #ac-online-card button,#ac-online-card input{border:2px solid #09090d;border-radius:8px;min-height:38px;padding:8px 12px;font:inherit;font-weight:800}
      #ac-online-card button{cursor:pointer;background:#fbbf24;color:#09090d;text-transform:uppercase;font-size:11px}
      #ac-online-card button.secondary{background:#34265c;color:#fff}
      #ac-online-card button.danger{background:#e11d48;color:#fff}
      #ac-online-card input{width:100%;background:#110c21;color:#fff;text-transform:uppercase;letter-spacing:.18em;text-align:center}
      #ac-online-card .ac-code{margin:16px 0;text-align:center;font-size:34px;letter-spacing:.22em;color:#67e8f9;font-weight:950}
      #ac-online-status{margin-top:13px;min-height:30px;border-radius:8px;background:#110c21;padding:9px;color:#d6d3d1;font-size:12px;text-align:center}
      #ac-online-status[data-type=success]{color:#86efac} #ac-online-status[data-type=error]{color:#fda4af}
      #ac-online-note{margin-top:14px;color:#a8a29e;font-size:10px}
      .ac-top-button{margin-left:6px!important;flex-shrink:0!important}
    `;
    document.head.appendChild(style);
  }

  function openModal() {
    if (modal) return;
    addModalStyles();
    modal = document.createElement('div'); modal.id = 'ac-online-modal';
    modal.innerHTML = `<div id="ac-online-card" role="dialog" aria-modal="true" aria-labelledby="ac-online-title">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:center"><h2 id="ac-online-title">Online 1v1 · Sala</h2><button class="secondary" data-close aria-label="Fechar">×</button></div>
      <p>Crie uma sala e envie o código de 5 caracteres ao seu amigo, ou entre com um código recebido.</p>
      <div class="ac-row"><button data-create style="flex:1">Criar sala</button><button data-join style="flex:1" class="secondary">Entrar na sala</button></div>
      <div data-body></div><div id="ac-online-status">Pronto para conectar.</div>
      <div id="ac-online-note">A conexão usa WebRTC com PeerJS e STUN público do Google. A sala não altera as regras, física ou gráficos do combate original.</div>
    </div>`;
    document.body.appendChild(modal); statusNode = qs('#ac-online-status', modal);
    qs('[data-close]', modal).onclick = closeModal;
    qs('[data-create]', modal).onclick = createRoom;
    qs('[data-join]', modal).onclick = showJoin;
    modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  }

  function ensurePeerScript() {
    return window.Peer ? Promise.resolve() : Promise.reject(new Error('PeerJS não carregado.'));
  }
  function attachConnection(conn) {
    connection = conn;
    setStatus('Sala conectada. Prepare o Duelo 1v1 no menu.', 'success');
    conn.on('data', (data) => {
      if (data?.type === 'ping') conn.send({ type: 'pong', at: data.at });
      if (data?.type === 'ready') setStatus('Seu amigo está pronto. Ambos podem iniciar o Duelo 1v1.', 'success');
    });
    conn.on('close', () => setStatus('A conexão foi encerrada.', 'error'));
    conn.on('error', () => setStatus('Falha na conexão da sala.', 'error'));
  }
  function createRoom() {
    cleanupPeer(); roomCode = randomCode(); isHost = true; setStatus('Criando sala…');
    ensurePeerScript().then(() => new Promise((resolve, reject) => {
      peer = new window.Peer(roomCode, PEER_CONFIG);
      peer.on('open', () => { resolve(); renderHostRoom(); });
      peer.on('connection', attachConnection);
      peer.on('error', (err) => { if (err.type === 'unavailable-id') { roomCode = randomCode(); peer.destroy(); createRoom(); } else { reject(err); } });
    })).catch(() => setStatus('Não foi possível criar a sala. Tente novamente.', 'error'));
  }
  function renderHostRoom() {
    const body = qs('[data-body]', modal);
    body.innerHTML = `<div class="ac-code">${roomCode}</div><div class="ac-row"><button data-copy style="flex:1">Copiar código</button><button data-start class="secondary" style="flex:1">Abrir duelo</button></div>`;
    qs('[data-copy]', body).onclick = async () => { const ok = await copy(roomCode); setStatus(ok ? 'Código copiado.' : 'Selecione e copie o código acima.', 'success'); };
    qs('[data-start]', body).onclick = startDuel;
    setStatus('Aguardando seu amigo entrar…');
  }
  function showJoin() {
    const body = qs('[data-body]', modal);
    body.innerHTML = `<div class="ac-row"><input maxlength="5" autocomplete="off" placeholder="CÓDIGO" data-code aria-label="Código da sala"><button data-connect>Conectar</button></div>`;
    qs('[data-connect]', body).onclick = joinRoom;
    qs('[data-code]', body).focus();
  }
  function joinRoom() {
    const code = (qs('[data-code]', modal)?.value || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{5}$/.test(code)) { setStatus('Digite um código válido de 5 caracteres.', 'error'); return; }
    cleanupPeer(); roomCode = code; setStatus('Conectando à sala…');
    ensurePeerScript().then(() => new Promise((resolve, reject) => {
      peer = new window.Peer(PEER_CONFIG);
      peer.on('open', () => { const conn = peer.connect(code, { reliable: true }); conn.on('open', () => { attachConnection(conn); resolve(); }); conn.on('error', reject); });
      peer.on('error', reject);
    })).then(() => { qs('[data-body]', modal).innerHTML = `<div class="ac-row"><button data-start style="flex:1">Abrir duelo</button></div>`; qs('[data-start]', modal).onclick = startDuel; }).catch(() => setStatus('Sala não encontrada ou expirada. Confira o código.', 'error'));
  }
  function startDuel() {
    try { connection?.send({ type: 'ready' }); } catch {}
    closeModal();
    const duel = buttonByText('DUELO 1V1 360°');
    if (duel) duel.click();
    setTimeout(() => { const fight = buttonByText('LUTAR COM LONGUINHO'); if (fight) fight.click(); }, 150);
  }

  function injectTopControls() {
    const header = qs('header');
    if (!header || qs('#ac-online-button')) return;
    const online = document.createElement('button'); online.id = 'ac-online-button'; online.className = 'manga-panel-sm inline-flex items-center gap-1 rounded-md bg-cyan-400 px-2 py-1 text-[10px] font-extrabold uppercase tracking-wide text-zinc-950 cursor-pointer ac-top-button'; online.textContent = 'ONLINE 1V1 (SALA)'; online.onclick = openModal;
    const install = document.createElement('button'); install.id = 'ac-download-button'; install.className = 'manga-panel-sm inline-flex items-center gap-1 rounded-md bg-amber-400 px-2 py-1 text-[10px] font-extrabold uppercase tracking-wide text-zinc-950 cursor-pointer ac-top-button'; install.textContent = 'BAIXAR JOGO'; install.onclick = installGame;
    header.append(online, install);
  }

  window.addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); deferredInstallPrompt = event; injectTopControls(); });
  window.addEventListener('appinstalled', () => { deferredInstallPrompt = null; });
  const observer = new MutationObserver(() => injectTopControls());
  observer.observe(document.documentElement, { childList: true, subtree: true });
  setInterval(injectTopControls, 1000);
  window.addEventListener('load', () => { injectTopControls(); if (isIOS) injectTopControls(); });
})();
