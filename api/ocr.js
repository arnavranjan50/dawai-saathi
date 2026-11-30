import { handleSpeechRoute } from '../server/speechMiddleware.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handler(req, res) {
  await handleSpeechRoute(req, res);
}
