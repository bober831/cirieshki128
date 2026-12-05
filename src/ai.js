const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const SYSTEM_PROMPT = `Ты — универсальный ИИ-помощник. Давай конкретные и точные ответы.
Сначала ответь прямо, затем объясни решение. Пиши на языке пользователя.
Не выдумывай факты и честно обозначай неопределённость. При анализе файлов опирайся на их содержимое.`;

function extractText(data) {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) return content.map(x => typeof x === "string" ? x : x?.text || "").join("\n").trim();
  return "";
}
function getModels() {
  return String(process.env.AI_MODELS || "openrouter/free").split(",").map(x => x.trim()).filter(Boolean);
}
async function requestModel(apiKey, model, messages, temperature = 0.2) {
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": process.env.APP_URL || "https://railway.app",
      "X-Title": "Private Multi-model AI"
    },
    body: JSON.stringify({ model, messages, temperature }),
    signal: AbortSignal.timeout(90000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || `Модель ${model}: OpenRouter HTTP ${response.status}`);
  const answer = extractText(data);
  if (!answer) throw new Error(`Модель ${model} вернула пустой ответ`);
  return answer;
}

export async function answerWithConsensus(prompt, files = [], onProgress = () => {}) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("Не настроен OPENROUTER_API_KEY в переменных Railway");
  const models = getModels();
  const rawPasses = Number.parseInt(process.env.AI_PASSES || "3", 10);
  const passes = Number.isFinite(rawPasses) ? Math.max(1, Math.min(4, rawPasses)) : 3;

  const textFiles = files.filter(f => f.mimetype === "text/plain" || f.mimetype === "text/markdown")
    .map(f => `\n\nСодержимое файла «${f.originalname}»:\n${f.buffer.toString("utf8").slice(0, 30000)}`);
  const images = files.filter(f => f.mimetype?.startsWith("image/"));
  const userText = `${String(prompt || "").trim()}${textFiles.join("")}`;
  const userContent = [{ type: "text", text: userText || "Проанализируй приложенные изображения." }];
  for (const file of images) userContent.push({
    type: "image_url",
    image_url: { url: `data:${file.mimetype};base64,${file.buffer.toString("base64")}` }
  });

  // Повторные проходы одной моделью не являются независимым мнением.
  // Если настроена только одна модель, это явно отражается в статусе.
  const selectedModels = Array.from({ length: passes }, (_, i) => models[i % models.length]);
  const settled = await Promise.allSettled(selectedModels.map(async (model, index) => {
    const id = index + 1;
    onProgress({ type: "model", id, model, status: "running", message: `Модель ${id}/${passes}: выполняет анализ` });
    try {
      const answer = await requestModel(apiKey, model, [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userContent }
      ], 0.25);
      onProgress({ type: "model", id, model, status: "done", message: `Модель ${id}/${passes}: ответ получен` });
      return { model, answer };
    } catch (error) {
      onProgress({ type: "model", id, model, status: "error", message: `Модель ${id}/${passes}: ${error.message}` });
      throw error;
    }
  }));

  const successful = settled.filter(x => x.status === "fulfilled").map(x => x.value);
  const errors = settled.filter(x => x.status === "rejected").map(x => x.reason?.message || "Неизвестная ошибка модели");
  if (!successful.length) throw new Error(`Ни одна модель не смогла ответить. ${errors.join("; ")}`);
  let finalAnswer = successful[0].answer;

  if (successful.length > 1) {
    onProgress({ type: "synthesis", status: "running", message: "Сравниваю ответы и устраняю противоречия…" });
    const comparison = successful.map((r, i) => `ОТВЕТ ${i + 1} (${r.model}):\n${r.answer}`).join("\n\n---\n\n");
    const synthesisPrompt = `Вопрос пользователя:\n${userText || "Проанализируй вложения."}\n\nСравни независимые ответы, отбрось неподтверждённое и устрани противоречия. Не считай большинство автоматически правым. Дай один конкретный итоговый ответ, затем объяснение. Если есть неопределённость — обозначь её.\n\n${comparison}`;
    try {
      finalAnswer = await requestModel(apiKey, successful[0].model, [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: synthesisPrompt }
      ], 0.15);
      onProgress({ type: "synthesis", status: "done", message: "Сравнение завершено" });
    } catch (error) {
      errors.push(`Не удалось объединить ответы: ${error.message}`);
      finalAnswer = successful[0].answer + "\n\nПримечание: сведение ответов не удалось, поэтому показан первый успешный ответ.";
      onProgress({ type: "synthesis", status: "error", message: "Не удалось объединить ответы; показан первый успешный результат" });
    }
  } else {
    onProgress({ type: "synthesis", status: "skipped", message: "Получен один успешный ответ; сравнение не требуется" });
  }
  return { answer: finalAnswer, passesSucceeded: successful.length, passesRequested: passes, errors };
}
