import { handleSpeechRoute } from '../server/speechMiddleware.js';

export default async function handler(req, res) {
  await handleSpeechRoute(req, res);
}
