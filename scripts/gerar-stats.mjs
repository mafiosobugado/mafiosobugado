// Gera assets/stats.svg e assets/langs.svg (mesmo visual dos cards do github-readme-stats) com os números REAIS,
// incluindo repositórios privados. O serviço público não enxerga repositório privado; aqui a consulta usa um token
// pessoal (escopo `repo` + `read:user`) em STATS_TOKEN (ou GH_TOKEN, para rodar local).
// Só números e nomes de linguagens vão para o SVG: nenhum nome de repositório privado.
import { writeFileSync } from "node:fs";

const token = process.env.STATS_TOKEN || process.env.GH_TOKEN;
if (!token) {
    console.log("::warning::STATS_TOKEN não configurado: os cards não foram atualizados.");
    process.exit(0);
}

async function graphql(query, variaveis = {}) {
    const resp = await fetch("https://api.github.com/graphql", {
        method: "POST",
        headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json", "User-Agent": "gerar-stats" },
        body: JSON.stringify({ query, variables: variaveis }),
    });
    const json = await resp.json();
    if (!resp.ok || json.errors || !json.data) {
        console.error("Falha na consulta ao GitHub:", resp.status, JSON.stringify(json.errors ?? json).slice(0, 300));
        process.exit(1);
    }
    return json.data;
}

const umAnoAtras = new Date(Date.now() - 365 * 24 * 3600 * 1000).toISOString();
const LANG = "languages(first:10, orderBy:{field:SIZE,direction:DESC}){ edges{ size node{ name color } } }";
const COMMITS = "defaultBranchRef{ target{ ... on Commit{ history(author:{id:$id}, since:$since){ totalCount } } } }";
const { viewer: { id } } = await graphql("{ viewer { id } }");
const d = (await graphql(`query($id:ID!,$since:GitTimestamp!){ viewer { id name followers{ totalCount }
  pullRequests(first:1){ totalCount } issues(first:1){ totalCount }
  contributionsCollection{ totalPullRequestReviewContributions }
  repositories(first:100, ownerAffiliations:OWNER, isFork:false){ nodes{ name stargazerCount ${LANG} ${COMMITS} } }
  repositoriesContributedTo(first:100, includeUserRepositories:false, contributionTypes:[COMMIT,PULL_REQUEST]){ nodes{ name isFork stargazerCount ${LANG} ${COMMITS} } }
} }`, { id, since: umAnoAtras })).viewer;

// Repositórios próprios + colaborações (sem forks), sem contar duas vezes o mesmo nome (cópia e original do mesmo projeto).
const porNome = new Map();
const proprios = new Set(d.repositories.nodes.map((r) => r.name.toLowerCase()));
for (const r of [...d.repositories.nodes, ...d.repositoriesContributedTo.nodes.filter((x) => !x.isFork)]) {
    const k = r.name.toLowerCase();
    const commits = r.defaultBranchRef?.target?.history?.totalCount ?? 0;
    const atual = porNome.get(k);
    if (!atual) porNome.set(k, { ...r, commits });
    else atual.commits = Math.max(atual.commits, commits);
}
const repos = [...porNome.values()];
const stars = repos.reduce((s, r) => s + r.stargazerCount, 0);
const commits = repos.reduce((s, r) => s + r.commits, 0);
const prs = d.pullRequests.totalCount;
const issues = d.issues.totalCount;
const reviews = d.contributionsCollection.totalPullRequestReviewContributions;
const contribuiuEm = repos.filter((r) => !proprios.has(r.name.toLowerCase()) && r.commits > 0).length;

// Rank: mesma fórmula do github-readme-stats.
const expCdf = (x) => 1 - 2 ** -x;
const logCdf = (x) => x / (1 + x);
const rankPct = (1 - (2 * expCdf(commits / 250) + 3 * expCdf(prs / 50) + 1 * expCdf(issues / 25) + 1 * expCdf(reviews / 2) + 4 * logCdf(stars / 50) + 1 * logCdf(d.followers.totalCount / 10)) / 12) * 100;
const NIVEIS = ["S", "A+", "A", "A-", "B+", "B", "B-", "C+", "C"];
const LIMITES = [1, 12.5, 25, 37.5, 50, 62.5, 75, 87.5, 100];
const nivel = NIVEIS[LIMITES.findIndex((t) => rankPct <= t)] ?? "C";

const bytes = new Map();
for (const r of repos) for (const e of r.languages.edges) {
    const a = bytes.get(e.node.name) ?? { size: 0, color: e.node.color || "#8b949e" };
    a.size += e.size;
    bytes.set(e.node.name, a);
}
const totalBytes = [...bytes.values()].reduce((s, a) => s + a.size, 0) || 1;
const linguagens = [...bytes.entries()].map(([nome, a]) => ({ nome, cor: a.color, pct: (a.size / totalBytes) * 100 })).sort((x, y) => y.pct - x.pct).slice(0, 6);

const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const fonte = `font-family="'Segoe UI',Ubuntu,Sans-Serif"`;
const nome = (d.name || "").trim();

const linhas = [
    ["star", "Total Stars Earned:", stars],
    ["commit", "Total Commits (last year):", commits],
    ["pr", "Total PRs:", prs],
    ["issue", "Total Issues:", issues],
    ["repo", "Contributed to (last year):", contribuiuEm],
];
const icone = {
    star: '<polygon points="8,1 10,6 15,6.2 11,9.5 12.5,15 8,12 3.5,15 5,9.5 1,6.2 6,6"/>',
    commit: '<circle cx="8" cy="8" r="6.5"/><path d="M8 4v4.2l2.8 1.8"/>',
    pr: '<circle cx="4" cy="3.5" r="1.8"/><circle cx="4" cy="12.5" r="1.8"/><circle cx="12" cy="12.5" r="1.8"/><path d="M4 5.3v5.4M12 10.7V6a2 2 0 0 0-2-2H8"/>',
    issue: '<circle cx="8" cy="8" r="6.5"/><path d="M8 4.5v4"/><circle cx="8" cy="11.2" r=".6" fill="#00b8ff"/>',
    repo: '<path d="M3 2.5h9.5v11H4.5A1.5 1.5 0 0 1 3 12z"/><path d="M3 12a1.5 1.5 0 0 1 1.5-1.5h8"/>',
};
const itens = linhas.map(([k, rot, val], i) => {
    const y = 68 + i * 25;
    return `<g transform="translate(25,${y - 12})" fill="none" stroke="#00b8ff" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${icone[k]}</g>` +
        `<text x="50" y="${y}" ${fonte} font-size="14" font-weight="600" fill="#c9d1d9">${rot}</text>` +
        `<text x="245" y="${y}" ${fonte} font-size="14" font-weight="600" fill="#c9d1d9">${Number(val).toLocaleString("en-US")}</text>`;
}).join("\n");
const circ = 2 * Math.PI * 40;
const progresso = Math.max(0, Math.min(100, 100 - rankPct)) / 100;
writeFileSync("assets/stats.svg", `<svg xmlns="http://www.w3.org/2000/svg" width="450" height="195" viewBox="0 0 450 195" role="img" aria-label="GitHub Stats">
<rect width="450" height="195" rx="4.5" fill="#0b0f19"/>
<text x="25" y="35" ${fonte} font-size="18" font-weight="600" fill="#00ffa3">${esc(nome)}'s GitHub Stats</text>
${itens}
<g transform="translate(350,102)"><circle r="40" fill="none" stroke="#a855f7" stroke-opacity=".2" stroke-width="6"/>
<circle r="40" fill="none" stroke="#a855f7" stroke-width="6" stroke-linecap="round" stroke-dasharray="${(circ * progresso).toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90)"/>
<text y="9" text-anchor="middle" ${fonte} font-size="26" font-weight="800" fill="#c9d1d9">${nivel}</text></g>
</svg>
`);

const L = 300;
const soma = linguagens.reduce((s, a) => s + a.pct, 0) || 1;
let x = 25;
const barra = linguagens.map((l) => {
    const w = (l.pct / soma) * (L - 50);
    const seg = `<rect x="${x.toFixed(1)}" y="52" width="${w.toFixed(1)}" height="8" fill="${l.cor}"/>`;
    x += w;
    return seg;
}).join("");
const legenda = linguagens.map((l, i) => {
    const cx = 25 + (i % 2) * 125;
    const cy = 86 + Math.floor(i / 2) * 25;
    return `<circle cx="${cx + 5}" cy="${cy - 4}" r="5" fill="${l.cor}"/><text x="${cx + 15}" y="${cy}" ${fonte} font-size="11" fill="#c9d1d9">${esc(l.nome)} ${l.pct.toFixed(2)}%</text>`;
}).join("\n");
writeFileSync("assets/langs.svg", `<svg xmlns="http://www.w3.org/2000/svg" width="${L}" height="165" viewBox="0 0 ${L} 165" role="img" aria-label="Most Used Languages">
<rect width="${L}" height="165" rx="4.5" fill="#0b0f19"/>
<text x="25" y="35" ${fonte} font-size="18" font-weight="600" fill="#00ffa3">Most Used Languages</text>
<clipPath id="b"><rect x="25" y="52" width="${L - 50}" height="8" rx="4"/></clipPath>
<g clip-path="url(#b)">${barra}</g>
${legenda}
</svg>
`);
console.log(`ok: commits=${commits} prs=${prs} issues=${issues} stars=${stars} contribuiuEm=${contribuiuEm} rank=${nivel} (${rankPct.toFixed(1)}), ${repos.length} repositórios`);
