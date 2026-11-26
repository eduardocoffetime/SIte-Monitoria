(function () {
    const CHAVE = 'monitora-agendamentos';
    const DIAS_A_FRENTE = 14;
    const DURACAO_MIN = 60;
    const chavesDia = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];

    MonitoraCatalogo.prepararDemonstracao();

    const disciplinas = MonitoraCatalogo.ler('disciplinas');
    const monitores = MonitoraCatalogo.ler('monitores');

    const selDisciplina = document.getElementById('disciplina');
    const listaMonitores = document.getElementById('listaMonitores');
    const listaHorarios = document.getElementById('listaHorarios');
    const listaMeus = document.getElementById('listaMeus');
    const contagemMeus = document.getElementById('contagemMeus');
    const resumo = document.getElementById('resumo');
    const erroForm = document.getElementById('erroForm');
    const formulario = document.getElementById('formAgendamento');
    const notificacao = document.getElementById('notificacao');

    const estado = { monitor: null, slot: null };

    /* ---------- utilidades ---------- */

    function el(tag, classe, texto) {
        const e = document.createElement(tag);
        if (classe) e.className = classe;
        if (texto !== undefined) e.textContent = texto;
        return e;
    }

    function normalizar(t) {
        return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    }

    function paraMinutos(hhmm) {
        const [h, m] = String(hhmm).split(':').map(Number);
        return h * 60 + (m || 0);
    }

    function deMinutos(min) {
        return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
    }

    function iso(data) {
        const m = String(data.getMonth() + 1).padStart(2, '0');
        const d = String(data.getDate()).padStart(2, '0');
        return `${data.getFullYear()}-${m}-${d}`;
    }

    function dataDeIso(valor) {
        const [a, m, d] = valor.split('-').map(Number);
        return new Date(a, m - 1, d);
    }

    function textoData(valor) {
        return dataDeIso(valor).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' });
    }

    function avisar(mensagem) {
        notificacao.textContent = mensagem;
        notificacao.classList.add('visivel');
        clearTimeout(avisar.timer);
        avisar.timer = setTimeout(() => notificacao.classList.remove('visivel'), 3500);
    }

    /* ---------- armazenamento ---------- */

    function lerAgendamentos() {
        try {
            const dados = JSON.parse(localStorage.getItem(CHAVE) || '[]');
            return Array.isArray(dados) ? dados : [];
        } catch {
            return [];
        }
    }

    function salvarAgendamentos(dados) {
        try {
            localStorage.setItem(CHAVE, JSON.stringify(dados));
            return true;
        } catch {
            return false;
        }
    }

    function ocupado(monitorId, data, inicio) {
        return lerAgendamentos().some((a) =>
            String(a.monitorId) === String(monitorId) && a.data === data && a.inicio === inicio);
    }

    /* ---------- horários do monitor ---------- */

    // Aceita texto ("Segunda-feira: 09:00 às 12:00; ...") ou lista de {dia, inicio, fim}
    function janelasDoMonitor(monitor) {
        let blocos = [];
        if (Array.isArray(monitor.atendimento)) {
            blocos = monitor.atendimento.map((h) => ({ dia: h.dia, inicio: h.inicio, fim: h.fim }));
        } else if (monitor.atendimento) {
            String(monitor.atendimento).split(';').forEach((parte) => {
                const i = parte.indexOf(':');
                if (i === -1) return;
                const horas = parte.slice(i + 1).match(/(\d{1,2}:\d{2})\D+(\d{1,2}:\d{2})/);
                if (horas) blocos.push({ dia: parte.slice(0, i), inicio: horas[1], fim: horas[2] });
            });
        }
        return blocos.filter((b) => b.dia && b.inicio && b.fim);
    }

    function gerarSlots(inicio, fim) {
        const slots = [];
        const ini = paraMinutos(inicio);
        const end = paraMinutos(fim);
        for (let t = ini; t + DURACAO_MIN <= end; t += DURACAO_MIN) {
            slots.push({ inicio: deMinutos(t), fim: deMinutos(t + DURACAO_MIN) });
        }
        if (!slots.length && end > ini) slots.push({ inicio: deMinutos(ini), fim: deMinutos(end) });
        return slots;
    }

    function diasComHorarios(monitor) {
        const janelas = janelasDoMonitor(monitor);
        const agora = new Date();
        const minutosAgora = agora.getHours() * 60 + agora.getMinutes();
        const resultado = [];

        for (let i = 0; i < DIAS_A_FRENTE; i++) {
            const dia = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + i);
            const chave = chavesDia[dia.getDay()];
            let slots = [];
            janelas
                .filter((j) => normalizar(j.dia).trim().startsWith(chave))
                .forEach((j) => { slots = slots.concat(gerarSlots(j.inicio, j.fim)); });
            if (i === 0) slots = slots.filter((s) => paraMinutos(s.inicio) > minutosAgora);
            if (slots.length) resultado.push({ data: iso(dia), slots });
        }
        return resultado;
    }

    /* ---------- desenho da tela ---------- */

    function monitoresDaDisciplina(disciplina) {
        return monitores.filter((m) => {
            const nome = (typeof m.disciplina === 'string' ? m.disciplina : m.disciplina && m.disciplina.nome)
                || m.disciplinaNome || m.materia || '';
            return String(m.disciplinaId) === String(disciplina.id)
                || normalizar(nome) === normalizar(disciplina.nome);
        });
    }

    function disciplinaAtual() {
        return disciplinas.find((d) => String(d.id) === selDisciplina.value);
    }

    function desenharDisciplinas() {
        const params = new URLSearchParams(window.location.search);
        const inicial = params.get('id');
        selDisciplina.replaceChildren();
        disciplinas.forEach((d) => {
            const op = el('option', '', d.areaNome ? `${d.nome} (${d.areaNome})` : d.nome);
            op.value = d.id;
            selDisciplina.appendChild(op);
        });
        if (inicial && disciplinas.some((d) => String(d.id) === inicial)) selDisciplina.value = inicial;
    }

    function desenharMonitores() {
        estado.monitor = null;
        estado.slot = null;
        listaMonitores.replaceChildren();
        const disciplina = disciplinaAtual();
        const lista = disciplina ? monitoresDaDisciplina(disciplina) : [];

        if (!lista.length) {
            listaMonitores.appendChild(el('p', 'vazio', 'Nenhum monitor cadastrado para esta disciplina.'));
            desenharHorarios();
            return;
        }

        lista.forEach((monitor) => {
            const rotulo = el('label', 'monitor-opcao');
            const radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = 'monitor';
            radio.value = monitor.id;
            radio.addEventListener('change', () => {
                estado.monitor = monitor;
                estado.slot = null;
                desenharHorarios();
            });
            const dias = [...new Set(janelasDoMonitor(monitor).map((j) => j.dia.trim()))].join(', ');
            rotulo.append(radio, el('strong', '', monitor.nome || 'Monitor'), el('span', '', dias || 'Sem horários informados'));
            listaMonitores.appendChild(rotulo);
        });
        desenharHorarios();
    }

    function desenharHorarios() {
        listaHorarios.replaceChildren();
        atualizarResumo();

        if (!estado.monitor) {
            listaHorarios.appendChild(el('p', 'vazio', 'Escolha um monitor para ver os horários livres.'));
            return;
        }

        const dias = diasComHorarios(estado.monitor);
        if (!dias.length) {
            listaHorarios.appendChild(el('p', 'vazio', `${estado.monitor.nome} não tem horários nos próximos ${DIAS_A_FRENTE} dias.`));
            return;
        }

        dias.forEach(({ data, slots }) => {
            const bloco = el('div', 'dia-bloco');
            bloco.appendChild(el('p', 'dia-titulo', textoData(data)));
            const grupo = el('div', 'slots');

            slots.forEach((slot) => {
                const botao = el('button', 'botao-slot', `${slot.inicio} às ${slot.fim}`);
                botao.type = 'button';
                const tomado = ocupado(estado.monitor.id, data, slot.inicio);
                botao.disabled = tomado;
                if (tomado) botao.title = 'Horário já reservado';
                const selecionado = estado.slot && estado.slot.data === data && estado.slot.inicio === slot.inicio;
                botao.setAttribute('aria-pressed', String(Boolean(selecionado)));
                botao.addEventListener('click', () => {
                    estado.slot = { data, inicio: slot.inicio, fim: slot.fim };
                    desenharHorarios();
                });
                grupo.appendChild(botao);
            });

            bloco.appendChild(grupo);
            listaHorarios.appendChild(bloco);
        });
    }

    function atualizarResumo() {
        erroForm.hidden = true;
        if (!estado.monitor || !estado.slot) {
            resumo.textContent = 'Escolha um horário para ver o resumo.';
            resumo.classList.remove('pronto');
            return;
        }
        const disciplina = disciplinaAtual();
        resumo.textContent = `${disciplina ? disciplina.nome : 'Monitoria'} com ${estado.monitor.nome}, `
            + `${textoData(estado.slot.data)}, das ${estado.slot.inicio} às ${estado.slot.fim}.`;
        resumo.classList.add('pronto');
    }

    function desenharMeus() {
        const hojeIso = iso(new Date());
        const lista = lerAgendamentos()
            .filter((a) => a.data >= hojeIso)
            .sort((a, b) => `${a.data}${a.inicio}`.localeCompare(`${b.data}${b.inicio}`));

        listaMeus.replaceChildren();
        contagemMeus.textContent = `${lista.length} ${lista.length === 1 ? 'agendamento' : 'agendamentos'}`;

        if (!lista.length) {
            listaMeus.appendChild(el('p', 'vazio', 'Você ainda não tem monitorias agendadas.'));
            return;
        }

        lista.forEach((a) => {
            const item = el('article', 'item-agendamento');
            const cancelar = el('button', 'botao-cancelar', 'Cancelar');
            cancelar.type = 'button';
            cancelar.addEventListener('click', () => {
                salvarAgendamentos(lerAgendamentos().filter((x) => x.id !== a.id));
                desenharMeus();
                desenharHorarios();
                avisar('Agendamento cancelado.');
            });
            item.append(
                el('strong', '', a.disciplina),
                el('p', '', `com ${a.monitorNome}`),
                el('p', 'quando', `${textoData(a.data)} · ${a.inicio} às ${a.fim}`),
                cancelar
            );
            listaMeus.appendChild(item);
        });
    }

    /* ---------- envio ---------- */

    function mostrarErro(texto) {
        erroForm.textContent = texto;
        erroForm.hidden = false;
    }

    formulario.addEventListener('submit', (evento) => {
        evento.preventDefault();
        const nome = document.getElementById('nomeAluno').value.trim();
        const email = document.getElementById('emailAluno').value.trim();
        const duvida = document.getElementById('duvida').value.trim();

        if (!estado.monitor) return mostrarErro('Escolha um monitor.');
        if (!estado.slot) return mostrarErro('Escolha um horário.');
        if (nome.length < 3) return mostrarErro('Informe seu nome (mínimo 3 letras).');
        if (!/^\S+@\S+\.\S+$/.test(email)) return mostrarErro('Informe um email válido.');
        if (ocupado(estado.monitor.id, estado.slot.data, estado.slot.inicio)) {
            estado.slot = null;
            desenharHorarios();
            return mostrarErro('Esse horário acabou de ser reservado. Escolha outro.');
        }

        const disciplina = disciplinaAtual();
        const agendamentos = lerAgendamentos();
        agendamentos.push({
            id: MonitoraCatalogo.criarId(),
            monitorId: estado.monitor.id,
            monitorNome: estado.monitor.nome,
            disciplina: disciplina ? disciplina.nome : '',
            data: estado.slot.data,
            inicio: estado.slot.inicio,
            fim: estado.slot.fim,
            alunoNome: nome,
            alunoEmail: email,
            duvida
        });

        if (!salvarAgendamentos(agendamentos)) {
            return mostrarErro('Não foi possível salvar. Verifique se o navegador permite armazenamento local.');
        }

        estado.slot = null;
        document.getElementById('duvida').value = '';
        desenharMeus();
        desenharHorarios();
        avisar('Monitoria agendada com sucesso!');
    });

    selDisciplina.addEventListener('change', desenharMonitores);

    desenharDisciplinas();
    desenharMonitores();
    desenharMeus();
})();