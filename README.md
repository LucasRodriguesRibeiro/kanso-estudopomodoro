# Kanso — Estúdio Pomodoro & Sons

Sistema web de estudos por **Pomodoro** com mixer de sons ambientes e alarmes sintetizados em tempo real usando a **Web Audio API** — zero dependências externas e 100% funcional offline.

## Recursos

- **Cronômetro Pomodoro completo**: modos *Foco*, *Pausa Curta* e *Pausa Longa* personalizáveis, ciclos configuráveis, início automático opcional, notificações do navegador e título dinâmico na aba.
- **Mixer de Sons Ambientes (Web Audio API)**: combine simultaneamente **Chuva Suave**, **Lareira**, **Ruído Marrom**, **Vento na Floresta**, **Ondas do Mar** e **Ondas Alpha (binaural 10 Hz)**, com volumes individuais, volume mestre, visualizador e 5 combinações prontas.
- **Alarmes & Foco Sonoro**: 4 alarmes sintetizados (*Sino Zen*, *Acorde Lo-Fi*, *Carrilhão* e *Pulso Digital*), tique-taque sutil opcional e sincronização de pausa do som ambiente com o cronômetro.
- **Plano de Estudos, Notas e Progresso**: gerenciamento de tarefas com categorias e estimativa de pomodoros, caderno de anotações da sessão, meta diária, sequência de dias (streak), gráfico semanal e histórico salvo em `localStorage`.
- **Modo Zen e Temas**: alternância entre tema **Escuro** e **Claro**, além de **Modo Zen** para foco absoluto.

## Atalhos de Teclado

| Tecla | Ação |
| --- | --- |
| `Espaço` | Iniciar / Pausar |
| `R` | Reiniciar etapa atual |
| `S` | Pular para próxima etapa |
| `M` | Silenciar / Ativar áudio |
| `Z` | Ativar / Sair do Modo Zen |

## Como executar

Você pode abrir o arquivo `index.html` diretamente no navegador ou rodar o servidor local em Node.js:

```bash
npm start
```

Depois acesse `http://127.0.0.1:3000`.
