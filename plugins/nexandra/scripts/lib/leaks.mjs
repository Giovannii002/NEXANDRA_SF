// Busca en los commits por publicar el detalle guardado en .nexandra/private/. No toca disco.
const flat = (text) => text.replace(/[`*]/g, "").replace(/\s+/g, " ").trim();

const sectionsOf = (text) => text.split(/^(?=## )/m).map((section) => ({ id: section.match(/^## (H-\d{2,})/)?.[1] ?? "sin ID", section }));

// `published` es la salida de `git log -p`: mensajes y contenido. `prose`, los mensajes y la spec.
// Encuentra copias, no paráfrasis: quien cierra también debe leer lo que va a publicar.
export const leakedFindings = (privateText, published, prose) => {
	const all = flat(published.replace(/^[+\- ]/gm, ""));
	const text = flat(prose);
	return sectionsOf(privateText).filter(({ section }) => {
		const sentences = section.split("\n").slice(1).flatMap((line) => line.split(/(?<=[.;:])\s+/)).map(flat)
			.filter((sentence) => sentence.length >= 30 && sentence.split(" ").length >= 5);
		const places = [...section.matchAll(/[\w./\\-]+\.\w+:\d+/g)].map(([place]) => place);
		return sentences.some((sentence) => all.includes(sentence)) || places.some((place) => text.includes(place));
	}).map(({ id }) => id);
};

// Al fusionar solo se conserva el detalle de los riesgos aceptados.
export const keepFindings = (privateText, ids) => {
	const kept = sectionsOf(privateText).filter(({ id }) => ids.includes(id)).map(({ section }) => section.trim());
	return kept.length ? `# Riesgos aceptados\n\n${kept.join("\n\n")}\n` : "";
};
