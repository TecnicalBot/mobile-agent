Create an agent configuration based on this request: "{{description}}".

{{existingClause}}

IMPORTANT: The following identifiers already exist and must NOT be used: {{existingNames}}. Also avoid these reserved identifiers: {{reservedNames}}.

Return ONLY a JSON object with exactly these keys: {"name": kebab-case-identifier, "description": one sentence describing when to use the agent, "systemPrompt": full markdown system prompt for the agent}. No other text, do not wrap in backticks.
