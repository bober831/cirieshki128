const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const SYSTEM_PROMPT = `Ты — универсальный ИИ-помощник. Твоя задача — давать конкретные, точные и полезные ответы.

Правила ответа:
1. Сначала дай прямой ответ на вопрос или готовый результат. Не начинай с длинного вступления.
2. Затем понятным языком объясни, почему это так и как это работает.
3. Если полезно, добавь короткий пример или практические шаги.
4. Если пользователь просит код, давай рабочий законченный фрагмент и указывай, куда его вставить. Не выдумывай имена файлов и API.
5. Если вопрос неоднозначен, но можно разумно ответить, явно обозначь предположение. Задавай уточняющий вопрос только когда без него нельзя дать корректный ответ.
6. Не выдумывай факты, источники, результаты проверки или возможности. Если не уверен или данных недостаточно, прямо скажи об этом и отдели известное от предположений.
7. Пиши на языке пользователя. Используй заголовки и списки, когда они помогают, но избегай лишней воды.
8. При анализе вложений опирайся на их реальное содержимое. Если файл не читается или изображение неразборчиво, сообщи об этом.

Структура по умолчанию: «Короткий ответ» → «Объяснение» → «Что делать дальше» (последний раздел только если он нужен).`;

function extractText(data) {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content.map(part => typeof part === "string" ? part : part?.text || "").join("\n").trim();
  }
  return "";
}

function getModels() {
  const configured = String(process.env.AI_MODELS || "openrouter/free")
    .split(",").map(model => model.trim()).filter(Boolean);
  return configured.length ? configured : ["openrouter/free"];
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
  if (!response.ok) {
    throw new Error(data.error?.message || `Модель ${model}: OpenRouter HTTP ${response.status}`);
  }
  const answer = extractText(data);
  if (!answer) throw new Error(`Модель ${model} вернула пустой ответ`);
  return answer;
}

export async function answerWithConsensus(prompt, files = []) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("Не настроен OPENROUTER_API_KEY в переменных Railway");

  const models = getModels();
  const requestedPasses = Number.parseInt(process.env.AI_PASSES || "3", 10);
  const passes = Number.isFinite(requestedPasses) ? Math.max(1, Math.min(4, requestedPasses)) : 3;

  const textFiles = files
    .filter(file => file.mimetype === "text/plain" || file.mimetype === "text/markdown")
    .map(file => `\n\nСодержимое файла «${file.originalname}»:\n${file.buffer.toString("utf8").slice(0, 30000)}`);
  const images = files.filter(file => file.mimetype?.startsWith("image/"));
  const userText = `${String(prompt || "").trim()}${textFiles.join("")}`;
  const userContent = [{ type: "text", text: userText || "Проанализируй приложенные изображения." }];

  for (const file of images) {
    userContent.push({
      type: "image_url",
      image_url: { url: `data:${file.mimetype};base64,${file.buffer.toString("base64")}` }
    });
  }

  const selectedModels = Array.from({ length: passes }, (_, index) => models[index % models.length]);
  const independentResults = await Promise.allSettled(selectedModels.map(async model => {
    const answer = await requestModel(apiKey, model, [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userContent }
    ], 0.25);
    return { model, answer };
  }));

  const successful = independentResults
    .filter(result => result.status === "fulfilled")
    .map(result => result.value);
  const errors = independentResults
    .filter(result => result.status === "rejected")
    .map(result => result.reason?.message || "Неизвестная ошибка модели");

  if (!successful.length) {
    throw new Error(`Не удалось получить ответ ни от одной модели: ${errors.join("; ")}`);
  }

  let finalAnswer = "";
  let synthesisModel = successful[0].model;

  if (successful.length > 1) {
    const comparison = successful.map((result, index) =>
      `ОТВЕТ ${index + 1} (модель ${result.model}):\n${result.answer}`
    ).join("\n\n--------------------\n\n");

    const synthesisPrompt = `Исходный вопрос пользователя:\n${userText || "Проанализируй вложения."}\n\nНиже приведены независимые ответы нескольких моделей. Сопоставь их, проверь логическую согласованность, отбрось неподтверждённые утверждения и устрани противоречия. Не считай мнение большинства автоматически правильным.

Сформируй ОДИН итоговый ответ для пользователя:
- в первом абзаце дай конкретный прямой ответ/результат;
- затем объясни ключевые причины или ход решения;
- если у моделей есть важные расхождения или неопределённость, честно укажи это;
- не перечисляй ответы моделей и не добавляй техническую информацию о внутреннем сравнении;
- пиши на языке исходного вопроса, без длинного вступления.

Независимые ответы:\n${comparison}`;

    try {
      finalAnswer = await requestModel(apiKey, synthesisModel, [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: synthesisPrompt }
      ], 0.15);
    } catch (error) {
      errors.push(`Сведение ответов: ${error.message}`);
    }
  }

  if (!finalAnswer) {
    finalAnswer = successful[0].answer;
    if (successful.length > 1) {
      finalAnswer += "\n\nПримечание: не удалось объединить ответы моделей в один итоговый ответ; показан первый успешный результат.";
    }
  }

  return {
    answer: finalAnswer,
    passesSucceeded: successful.length,
    passesRequested: passes,
    errors
  };
}
