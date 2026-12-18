// Gera assets/stats.svg e assets/langs.svg com os números do GitHub INCLUINDO repositórios privados.
// Precisa de um token pessoal (escopo `repo` + `read:user`) em STATS_TOKEN (ou GH_TOKEN, para rodar local).
// Sai só com números e nomes de linguagens: nenhum nome de repositório privado vai para o SVG.
import { writeFileSync } from "node:fs";

const token = process.env.STATS_TOKEN || process.env.GH_TOKEN;
if (!token) {
    console.log("::warning::STATS_TOKEN não configurado: os cards não foram atualizados (veja o README do repositório).");
    process.exit(0);
}

const consulta = `{ viewer { name
  pullRequests(first:1){ totalCount } issues(first:1){ totalCount }
  repositories(first:100, ownerAffiliations:OWNER, isFork:false){ totalCount nodes{ name stargazerCount languages(first:10, orderBy:{field:SIZE,direction:DESC}){ edges{ size node{ name color } } } } }
  repositoriesContributedTo(first:100, includeUserRepositories:false, contributionTypes:[COMMIT,PULL_REQUEST]){ nodes{ name isFork stargazerCount languages(first:10, orderBy:{field:SIZE,direction:DESC}){ edges{ size node{ name color } } } } }
  contributionsCollection{ contributionCalendar{ totalContributions } }
} }`;

const resp = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json", "User-Agent": "gerar-stats" },
    body: JSON.stringify({ query: consulta }),
});
const json = await resp.json();
if (!resp.ok || json.errors || !json.data?.viewer) {
    console.error("Falha na consulta ao GitHub:", resp.status, JSON.stringify(json.errors ?? json).slice(0, 300));
    process.exit(1);
}
const v = json.data.viewer;

// Repositórios próprios + colaborações (sem forks), sem contar duas vezes o mesmo nome (ex.: cópia e original do mesmo projeto).
const vistos = new Set();
const repos = [];
for (const r of [...v.repositories.nodes, ...v.repositoriesContributedTo.nodes.filter((x) => !x.isFork)]) {
    if (vistos.has(r.name.toLowerCase())) continue;
    vistos.add(r.name.toLowerCase());
    repos.push(r);
}
const estrelas = repos.reduce((s, r) => s + r.stargazerCount, 0);

const bytes = new Map();
for (const r of repos) for (const e of r.languages.edges) {
    const a = bytes.get(e.node.name) ?? { size: 0, color: e.node.color || "#8b949e" };
    a.size += e.size;
    bytes.set(e.node.name, a);
}
const totalBytes = [...bytes.values()].reduce((s, a) => s + a.size, 0) || 1;
const linguagens = [...bytes.entries()].map(([nome, a]) => ({ nome, cor: a.color, pct: (a.size / totalBytes) * 100 })).sort((x, y) => y.pct - x.pct).slice(0, 6);

const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const nome = (v.name || "").trim();
const fonte = `font-family="'Segoe UI',Inter,'Helvetica Neue',Arial,sans-serif"`;

const linhas = [
    ["star", "Estrelas recebidas", estrelas],
    ["commit", "Contribuições (12 meses)", v.contributionsCollection.contributionCalendar.totalContributions],
    ["pr", "Pull requests", v.pullRequests.totalCount],
    ["issue", "Issues", v.issues.totalCount],
    ["repo", "Repositórios (com colaborações)", repos.length],
];
const icone = {
    star: '<polygon points="8,1 10,6 15,6.2 11,9.5 12.5,15 8,12 3.5,15 5,9.5 1,6.2 6,6" />',
    commit: '<circle cx="8" cy="8" r="3.2"/><path d="M0 8h4.8M11.2 8H16"/>',
    pr: '<circle cx="4" cy="3.5" r="1.8"/><circle cx="4" cy="12.5" r="1.8"/><circle cx="12" cy="12.5" r="1.8"/><path d="M4 5.3v5.4M12 10.7V6a2 2 0 0 0-2-2H8"/>',
    issue: '<circle cx="8" cy="8" r="6.5"/><circle cx="8" cy="8" r="1" fill="#00b8ff"/>',
    repo: '<path d="M3 2.5h9.5v11H4.5A1.5 1.5 0 0 1 3 12z"/><path d="M3 12a1.5 1.5 0 0 1 1.5-1.5h8"/>',
};
const linhasSvg = linhas.map(([k, rot, val], i) => {
    const y = 60 + i * 22;
    return `<g transform="translate(24,${y - 12})" fill="none" stroke="#00b8ff" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${icone[k]}</g>` +
        `<text x="50" y="${y}" ${fonte} font-size="14" font-weight="600" fill="#c9d1d9">${esc(rot)}</text>` +
        `<text x="396" y="${y}" text-anchor="end" ${fonte} font-size="14" font-weight="700" fill="#c9d1d9">${Number(val).toLocaleString("pt-BR")}</text>`;
}).join("\n");

writeFileSync("assets/stats.svg", `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="170" viewBox="0 0 420 170" role="img" aria-label="Números do GitHub">
<rect width="420" height="170" rx="8" fill="#0b0f19"/>
<text x="24" y="34" ${fonte} font-size="18" font-weight="600" fill="#00ffa3">${esc(nome ? `${nome} · números no GitHub` : "Números no GitHub")}</text>
${linhasSvg}
<text x="396" y="164" text-anchor="end" ${fonte} font-size="10" fill="#7d8590">inclui repositórios privados</text>
</svg>
`);

const L = 340;
let x = 20;
const barra = linguagens.map((l) => {
    const w = Math.max(2, (l.pct / linguagens.reduce((s, a) => s + a.pct, 0)) * (L - 40));
    const seg = `<rect x="${x.toFixed(1)}" y="52" width="${w.toFixed(1)}" height="8" fill="${l.cor}"/>`;
    x += w;
    return seg;
}).join("");
const legenda = linguagens.map((l, i) => {
    const cx = 20 + (i % 2) * 160;
    const cy = 86 + Math.floor(i / 2) * 24;
    return `<circle cx="${cx + 5}" cy="${cy - 4}" r="5" fill="${l.cor}"/><text x="${cx + 18}" y="${cy}" ${fonte} font-size="12" fill="#c9d1d9">${esc(l.nome)} ${l.pct.toFixed(1).replace(".", ",")}%</text>`;
}).join("\n");
writeFileSync("assets/langs.svg", `<svg xmlns="http://www.w3.org/2000/svg" width="${L}" height="170" viewBox="0 0 ${L} 170" role="img" aria-label="Linguagens mais usadas">
<rect width="${L}" height="170" rx="8" fill="#0b0f19"/>
<text x="20" y="34" ${fonte} font-size="18" font-weight="600" fill="#00ffa3">Linguagens mais usadas</text>
<clipPath id="b"><rect x="20" y="52" width="${L - 40}" height="8" rx="4"/></clipPath>
<g clip-path="url(#b)">${barra}</g>
${legenda}
<text x="${L - 20}" y="165" text-anchor="end" ${fonte} font-size="10" fill="#7d8590">inclui repositórios privados</text>
</svg>
`);
console.log(`stats.svg e langs.svg gerados (${repos.length} repositórios, ${linguagens.length} linguagens).`);
