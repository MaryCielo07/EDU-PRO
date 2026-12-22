export default function handler(req, res) {
    res.status(200).json({ estado: 'ok', fecha: new Date().toISOString() });
}
