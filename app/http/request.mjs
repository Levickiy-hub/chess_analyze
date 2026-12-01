export async function body(req) {
  let text = '',
    size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8 * 1024 * 1024)
      throw new Error('Размер запроса превышает 8 MB.');
    text += chunk;
  }
  try {
    return JSON.parse(text || '{}');
  } catch {
    throw new Error('Некорректный JSON.');
  }
}
