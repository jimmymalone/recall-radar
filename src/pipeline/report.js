// Stage 5 — REPORT: turn ranked results into the plain-English report the UI renders.

const HEADLINE = {
  recalled: (p) => `Recalled: ${p.name}`,
  possible: (p) => `Possible recall: ${p.name}`,
  not_affected: (p) => `Checked: ${p.name} — a recall exists but your details don't match it`,
  clear: (p) => `No recall found: ${p.name}`,
};

const CHECK_HINT = {
  model: 'Check the model number (usually on a label underneath or on the back).',
  upc: 'Check the barcode number on the packaging.',
  lot: 'Check the lot or batch code printed on the package.',
};

function nextSteps(match) {
  if (match.status !== 'possible') return [];
  return match.evidence.filter((f) => f.status === 'unknown' && CHECK_HINT[f.field]).map((f) => `${CHECK_HINT[f.field]} Recalled: ${f.recallValue}.`);
}

export function buildReport(ranked, { products, transcript = null, dataInfo, models, calls, startedAt, clientMode }) {
  const items = ranked.map((r) => {
    const status = r.matches[0]?.status || 'clear';
    return {
      product: r.product,
      status,
      headline: HEADLINE[status](r.product),
      matches: r.matches.map((m) => ({
        id: m.recall.id,
        status: m.status,
        confidence: m.confidence,
        title: m.recall.title,
        agency: m.recall.agency,
        source: m.recall.source,
        recallDate: m.recall.recallDate,
        classification: m.recall.classification || null,
        whyItMatters: m.whyItMatters,
        whatToDo: m.whatToDo,
        remedyIsGeneric: m.recall.remedyIsGeneric,
        checkNext: nextSteps(m),
        evidence: m.evidence,
        retrievedVia: m.retrievedVia,
        similarity: m.similarity,
        llmVerdict: m.llmVerdict,
        explanationSource: m.explanationSource,
        sourceUrl: m.recall.url,
        sourceUrlIsIndex: !!m.recall.urlIsIndex,
        sample: !!m.recall.sample,
      })),
      related: r.related,
      warnings: [
        ...(r.product.droppedFields?.length ? [`Ignored ${r.product.droppedFields.join(', ')} not found in your text.`] : []),
        ...(r.llmError ? ['The AI explanation was unavailable; showing the official record text instead.'] : []),
        ...(r.rejectedIds.length ? [`Discarded ${r.rejectedIds.length} reference(s) to records that were not retrieved.`] : []),
      ],
    };
  });
  const count = (s) => items.filter((i) => i.status === s).length;
  return {
    generatedAt: new Date().toISOString(),
    summary: {
      checked: items.length,
      recalled: count('recalled'),
      possible: count('possible'),
      notAffected: count('not_affected'),
      clear: count('clear'),
      recordsSearched: dataInfo.count,
    },
    items,
    transcript,
    data: dataInfo,
    demo: clientMode === 'mock',
    pipeline: {
      clientMode,
      models,
      calls,
      totalMs: Date.now() - startedAt,
      extractedCount: products.length,
    },
    disclaimer:
      'Recall Radar is an aid, not an official notice. Always confirm with the linked official source or the manufacturer.' +
      (dataInfo.mode === 'sample' ? ' This demo uses SAMPLE recall records that are not real recalls.' : ''),
  };
}
