// Made-up Crossref records.
export const item = (more) => ({
  title: ["Moss and rain"], DOI: "10.1000/moss", issued: { "date-parts": [[2018]] }, type: "journal-article", author: ["Ada", "Bo", "Cy", "Di"].map((family) => ({ family })),
  "container-title": ["Moss Journal"], volume: "4", issue: "2", page: "10-19", "is-referenced-by-count": 12, score: 5, ...more,
});
export const byDate = (type, DOI, parts) => ({ type, DOI, updated: { "date-parts": [parts] } });
