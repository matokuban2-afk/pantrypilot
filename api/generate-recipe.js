export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({ error: "AI is not configured yet. Add OPENAI_API_KEY in Vercel Project Settings → Environment Variables, then redeploy." });
  }

  try {
    const body = req.body || {};
    const foods = Array.isArray(body.foods) ? body.foods.slice(0, 60) : [];
    if (!foods.length) return res.status(400).json({ error: "Add food to your pantry first." });

    const safeFoods = foods.map(f => ({
      name: String(f.name || "").slice(0, 80),
      quantity: String(f.quantity || "").slice(0, 50),
      category: String(f.category || "").slice(0, 40),
      labelDate: String(f.labelDate || "").slice(0, 20)
    })).filter(f => f.name);

    if (!safeFoods.length) return res.status(400).json({ error: "No valid pantry ingredients were provided." });

    const prompt = {
      pantry: safeFoods,
      meal_type: String(body.mealType || "Any meal").slice(0, 30),
      maximum_time: String(body.maxTime || "Any time").slice(0, 30),
      dietary_preference: String(body.dietaryPreference || "No preference").slice(0, 40),
      servings: Math.max(1, Math.min(6, Number(body.servings) || 2))
    };

    const apiResponse = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-6.3-astra",
        instructions: `You are PantryPilot, a careful and practical cooking assistant. Create exactly 3 distinct, realistic recipes primarily using the user's listed pantry foods. Respect the dietary preference and time limit. Do not claim an ingredient is available unless it appears in the pantry. You may suggest a small number of missing ingredients, but list them separately. Use the label dates to prioritize foods that appear to need using soon, but NEVER infer that food is safe because of a date; tell users to inspect labels and food condition. Never recommend unsafe raw animal products. Give quantities for the requested servings and clear numbered cooking steps. Return ONLY valid JSON with this shape: {"recipes":[{"title":"...","description":"...","time_minutes":20,"difficulty":"Easy","ingredients":[{"name":"...","amount":"..."}],"steps":["..."],"missing_ingredients":["..."]}]}.`,
        input: JSON.stringify(prompt),
        max_output_tokens: 1800
      })
    });

    const result = await apiResponse.json();
    if (!apiResponse.ok) {
      const message = result?.error?.message || "The AI provider returned an error.";
      return res.status(apiResponse.status >= 500 ? 502 : 400).json({ error: message.slice(0, 300) });
    }

    const outputText = (result.output || [])
      .filter(item => item.type === "message")
      .flatMap(item => item.content || [])
      .filter(item => item.type === "output_text")
      .map(item => item.text || "")
      .join("\n");

    let parsed;
    try {
      const cleaned = outputText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      parsed = JSON.parse(cleaned);
    } catch {
      return res.status(502).json({ error: "The AI response could not be read. Please try again." });
    }

    const recipes = Array.isArray(parsed.recipes) ? parsed.recipes.slice(0, 3) : [];
    if (!recipes.length) return res.status(502).json({ error: "The AI did not return recipes. Please try again." });
    return res.status(200).json({ recipes });
  } catch (error) {
    return res.status(500).json({ error: "Could not generate recipes right now. Please try again." });
  }
}
