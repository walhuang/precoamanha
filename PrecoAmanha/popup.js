// Variáveis globais para os elementos
let inputSalario, inputMoeda, inputHrsDia, inputDiasSem;

document.addEventListener('DOMContentLoaded', () => {

    inputSalario = document.getElementById('salario');
    inputMoeda = document.getElementById('moeda');
    inputHrsDia = document.getElementById('hrsDia');
    inputDiasSem = document.getElementById('diasSem');
    const btnRodar = document.getElementById('btnRodar');

    // 1. Recuperar todos os dados salvos
    chrome.storage.sync.get(['salario', 'moeda', 'hrsDia', 'diasSem'], (data) => {
        if (data.salario) inputSalario.value = data.salario;
        if (data.moeda) inputMoeda.value = data.moeda;
        if (data.hrsDia) inputHrsDia.value = data.hrsDia;
        if (data.diasSem) inputDiasSem.value = data.diasSem;
        atualizarCalculos(); // Calcula logo ao abrir
    });

    // 2. Ouvintes de Eventos
    inputSalario.addEventListener('input', (e) => {
        let v = e.target.value.replace(/\D/g, "");
        if (v) {
            v = (parseFloat(v) / 100).toLocaleString('pt-BR', {
                minimumFractionDigits: 2,
                style: 'currency',
                currency: 'BRL'
            });
        }
        e.target.value = v;
        atualizarCalculos();
        chrome.storage.sync.set({ salario: v });
    });

    inputHrsDia.addEventListener('input', () => {
        atualizarCalculos();
        chrome.storage.sync.set({ hrsDia: inputHrsDia.value });
    });

    inputDiasSem.addEventListener('input', () => {
        atualizarCalculos();
        chrome.storage.sync.set({ diasSem: inputDiasSem.value });
    });

    inputMoeda.addEventListener('input', () => {
        chrome.storage.sync.set({ moeda: inputMoeda.value });
    });

    // 3. Clique do Botão
    btnRodar.addEventListener('click', async () => {
        try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (!tab?.id) return;

            const termo = inputMoeda.value; // ex: "R$"
            const salario = stringParaNumero(inputSalario.value);
            const hDia = parseFloat(inputHrsDia.value);
            const dSem = parseFloat(inputDiasSem.value);

            await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                func: transformarNaTela,
                args: [termo, salario, hDia, dSem]
            });
        } catch (err) {
            console.error("Erro:", err);
        }
    });
});

// Funções de Suporte ao Cálculo
function stringParaNumero(valorFormatado) {
    if (!valorFormatado) return 0;
    const apenasNumeros = valorFormatado.replace(/[^\d,]/g, '').replace(',', '.');
    return parseFloat(apenasNumeros) || 0;
}

function formatarMoeda(valor) {
    return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function atualizarCalculos() {
    if (!inputSalario || !inputHrsDia || !inputDiasSem) return;

    const salarioBruto = stringParaNumero(inputSalario.value);
    const hrsDia = parseFloat(inputHrsDia.value) || 0;
    const diasSem = parseFloat(inputDiasSem.value) || 0;

    if (salarioBruto > 0 && hrsDia > 0 && diasSem > 0) {
        const valorDia = salarioBruto / (diasSem * 4.33); // 4.33 é a média de semanas por mês num ano 52{ semanas} / 12{ meses} = 4,333...$
        const valorHora = valorDia / hrsDia;

        document.getElementById('valDia').innerText = formatarMoeda(valorDia);
        document.getElementById('valHora').innerText = formatarMoeda(valorHora);
    }
}

// Injeção na tela
function transformarNaTela(termo, salarioBase, hrsDia, diasSem) {
    if (!termo || !salarioBase || !hrsDia || !diasSem) return;

    const diasNoMes = diasSem * 4.33;
    const valorHora = salarioBase / (diasNoMes * hrsDia);

    const converterParaTempo = (valorMonetario) => {
        let totalHoras = valorMonetario / valorHora;
        let m = Math.floor(totalHoras / (hrsDia * diasNoMes));
        let d = Math.floor((totalHoras % (hrsDia * diasNoMes)) / hrsDia);
        let h = Math.floor(totalHoras % hrsDia);
        let min = Math.round((totalHoras % 1) * 60);

        let parts = [];
        if (m > 0) parts.push(`${m}m`);
        if (d > 0) parts.push(`${d}d`);
        if (h > 0) parts.push(`${h}h`);
        if (min > 0 && m === 0) parts.push(`${min}min`);
        
        return "⏳ " + (parts.join(" ") || "<1min");
    };

    // --- PARTE 1: O CIRURGIÃO (Frete, Parcelas, Textos soltos) ---
    const termoEscapado = termo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regexCompleta = new RegExp(termoEscapado + "\\s?([\\d\\.,]+)", "gi");

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
    let node;
    while (node = walker.nextNode()) {
        if (node.textContent.includes(termo)) {
            const novoTexto = node.textContent.replace(regexCompleta, (match, valorCapturado) => {
                const valorLimpo = parseFloat(valorCapturado.replace(/\./g, '').replace(',', '.'));
                return (!isNaN(valorLimpo) && valorLimpo > 0) ? converterParaTempo(valorLimpo) : match;
            });
            if (node.textContent !== novoTexto) node.textContent = novoTexto;
        }
    }

    // --- PARTE 2: O DEMOLIDOR (Preços Crus do ML e Amazon) ---
    // Procuramos especificamente as "caixas" que o ML usa para preços grandes
    const seletoresPrecoCru = [
        '.andes-money-amount', // Classe principal do Mercado Livre
        '.a-price',            // Classe principal da Amazon
        //'.a-price-symbol',    // Símbolo da moeda na Amazon, às vezes o preço é dividido em partes
        //'.a-price-whole',      // Adicionado conforme você sugeriu
        //'.a-price-fraction',   // Sugiro adicionar para converter os centavos isolados também
        '.a-offscreen',        // Classe que a Amazon usa para acessibilidade, mas que contém o preço completo
        '.price-tag',          // Comum em outros sites
    ];

seletoresPrecoCru.forEach(seletor => {
    document.querySelectorAll(seletor).forEach(container => {
        if (container.dataset.transformed) return;

        // 1. Tenta pegar o texto do 'a-offscreen' (que é o mais completo na Amazon)
        // Se não existir, pega o innerText normal.
        let offscreen = container.querySelector('.a-offscreen');
        let textoBruto = offscreen ? offscreen.innerText : container.innerText;
        
        // 2. Normaliza espaços (mata o &nbsp;)
        let textoLimpo = textoBruto.normalize('NFKC').replace(/\s/g, '');

        // 3. Verifica se o termo (R$) está presente
        if (textoLimpo.includes(termo.replace(/\s/g, '')) || seletor === '.a-price-whole') {
            
            // --- LIMPEZA DE PREÇO BRASILEIRO ---
            // Remove o R$, remove o ponto do milhar, troca vírgula por ponto.
            let apenasNumeros = textoLimpo
                .replace(termo.replace(/\s/g, ''), '')
                .replace(/\./g, '') 
                .replace(',', '.');

            let valorFinal = parseFloat(apenasNumeros);

            if (!isNaN(valorFinal) && valorFinal > 0) {
                // 4. TRANSFORMAÇÃO
                // Em vez de dar innerText no container (que deleta os spans),
                // nós vamos apenas esconder o que tem dentro e colocar o tempo.
                
                // Se for o container pai (.a-price), limpamos o conteúdo
                container.innerHTML = ''; 
                
                const timeSpan = document.createElement('span');
                timeSpan.innerText = converterParaTempo(valorFinal);
                timeSpan.style.color = "#00a650"; // Verde
                timeSpan.style.fontWeight = "bold";
                
                if (seletor === '.a-price-whole') {
                    timeSpan.style.fontSize = "0.7em";
                }

                container.appendChild(timeSpan);
                container.dataset.transformed = "true";
                container.style.display = "inline-block";
            }
        }
    });
});

}