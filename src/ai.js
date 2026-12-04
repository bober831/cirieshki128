const endpoint = "https://openrouter.ai/api/v1/chat/completions";

export async function answerWithConsensus(prompt, files = []) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  const models = (process.env.AI_MODELS || "openrouter/free").split(",").map(x => x.trim()).filter(Boolean);
  const passes = Math.max(1, Math.min(4, Number(process.env.AI_PASSES || 3)));
  if (!apiKey) throw new Error("Настройте OPENROUTER_API_KEY");

  const textFiles = files.filter(f => f.mimetype === "text/plain" || f.mimetype === "text/markdown")
    .map(f => `\n\nСодержимое файла "${f.originalname}":\n${f.buffer.toString("utf8").slice(0, 30000)}`);
  const images = files.filter(f => f.mimetype.startsWith("image/"));
  const userText = prompt + textFiles.join("");
  const content = [{ type: "text", text: userText }];
  for (const f of images) {
    content.push({
      type: "image_url",
      image_url: { url: `data:${f.mimetype};base64,${f.buffer.toString("base64")}` }
    });
  }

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
          { role: "system", content: "Отвечай точно. Анализируй приложенные изображения и текстовые файлы. Если содержимое неразборчиво или неизвестно, скажи об этом." },
          { role: "user", content }
        ],
        temperature: 0.2
      }),
      signal: AbortSignal.timeout(90000)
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

  let finalAnswer = "";
  if (good.length > 1) {
    try {
      const comparison = good.map((x, i) => `ОТВЕТ ${i + 1} (${x.model}):\n${x.text}`).join("\n\n---\n\n");
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: good[0].model,
          messages: [
            { role: "system", content: "Сравни независимые ответы, отметь расхождения и дай единый точный итог. Не выдумывай факты." },
            { role: "user", content: `ВОПРОС:\n${userText}\n\n${comparison}` }
          ],
          temperature: 0.1
        }),
        signal: AbortSignal.timeout(90000)
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok) finalAnswer = data.choices?.[0]?.message?.content || "";
    } catch {}
  }
  return {
    answer: finalAnswer || good.map((x, i) => `Ответ ${i + 1} (${x.model}):\n${x.text}`).join("\n\n---\n\n"),
    passesSucceeded: good.length, passesRequested: passes, errors
  };
}