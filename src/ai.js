const endpoint = "https://openrouter.ai/api/v1/chat/completions";

export async function answerWithConsensus(prompt) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  const models = (process.env.AI_MODELS || "").split(",").map(x => x.trim()).filter(Boolean);
  const passes = Math.max(1, Math.min(4, Number(process.env.AI_PASSES || 3)));
  if (!apiKey || !models.length) throw new Error("Настройте OPENROUTER_API_KEY и AI_MODELS");

  // Run independent model passes concurrently. The final synthesis is deliberately
  // a separate pass so the raw model outputs are compared rather than blindly repeated.
  const selected = Array.from({ length: passes }, (_, i) => models[i % models.length]);
  const results = await Promise.allSettled(selected.map(async model => {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.APP_URL || "https://railway.app",
        "X-Title": "Private Multi-pass AI"
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "Answer accurately. If uncertain, say so. Do not invent sources." },
          { role: "user", content: prompt }
        ],
        temperature: 0.2
      }),
      signal: AbortSignal.timeout(60000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error?.message || `OpenRouter HTTP ${response.status}`);
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new Error("Пустой ответ модели");
    return { model, text };
  }));

  const good = results.filter(r => r.status === "fulfilled").map(r => r.value);
  const errors = results.filter(r => r.status === "rejected").map(r => r.reason?.message || "Ошибка модели");
  if (!good.length) throw new Error(`Все запросы к моделям завершились ошибкой: ${errors.join("; ")}`);

  // Use one of the configured models to compare successful answers and produce a
  // concise synthesis. If synthesis fails, return the individual answers safely.
  let finalAnswer = "";
  try {
    const judge = good[0].model;
    const comparison = good.map((x, i) => `ОТВЕТ ${i + 1} (${x.model}):\n${x.text}`).join("\n\n---\n\n");
    const r = await fetch(endpoint, {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: judge,
        messages: [
          { role: "system", content: "Сравни независимые ответы. Отметь совпадения и расхождения, исправь явные ошибки и дай один итоговый ответ. Не выдумывай факты; при неопределённости укажи её." },
          { role: "user", content: `ИСХОДНЫЙ ВОПРОС:\n${prompt}\n\n${comparison}` }
        ],
        temperature: 0.1
      }),
      signal: AbortSignal.timeout(60000)
    });
    const data = await r.json().catch(() => ({}));
    if (r.ok) finalAnswer = data.choices?.[0]?.message?.content || "";
  } catch {}
  return {
    answer: finalAnswer || good.map((x, i) => `Ответ ${i + 1} (${x.model}):\n${x.text}`).join("\n\n---\n\n"),
    passesSucceeded: good.length,
    passesRequested: passes,
    errors
  };
}