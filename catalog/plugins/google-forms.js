// @mobile-agent-plugin {"name":"google-forms","version":"1.0.0","description":"Create Google Forms from chat through your own Google Apps Script web app.","author":"TecnicalBot"}

const SCRIPT_URL_SECRET = "GOOGLE_APPS_SCRIPT_URL";
const SCRIPT_TOKEN_SECRET = "GOOGLE_APPS_SCRIPT_TOKEN";

const QUESTION_TYPES = [
  "short_text",
  "paragraph",
  "multiple_choice",
  "checkboxes",
  "dropdown",
  "scale",
  "date",
  "time",
  "rating",
  "section",
];

const FORM_INPUT_SCHEMA = {
  type: "object",
  properties: {
    title: {
      type: "string",
      description: "The form title shown to responders.",
    },
    description: {
      type: "string",
      description: "Optional description shown under the title.",
    },
    publish: {
      type: "boolean",
      description:
        "Publish the form and start accepting responses. Defaults to true.",
    },
    questions: {
      type: "array",
      minItems: 1,
      maxItems: 50,
      description: "Questions in display order.",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          description: { type: "string" },
          type: { type: "string", enum: QUESTION_TYPES },
          required: { type: "boolean" },
          options: {
            type: "array",
            items: { type: "string" },
            minItems: 2,
            maxItems: 50,
            description:
              "Required for multiple_choice, checkboxes, and dropdown. Two to 50 distinct choices.",
          },
          low: {
            type: "integer",
            minimum: 0,
            maximum: 1,
            description: "Scale lower bound: 0 or 1. Defaults to 1.",
          },
          high: {
            type: "integer",
            minimum: 3,
            maximum: 10,
            description: "Scale upper bound: 3 to 10. Defaults to 5.",
          },
          lowLabel: { type: "string" },
          highLabel: { type: "string" },
          includeYear: {
            type: "boolean",
            description: "Date questions only. Defaults to true.",
          },
          ratingScaleLevel: {
            type: "integer",
            minimum: 3,
            maximum: 10,
            description: "Rating questions only. Defaults to 5.",
          },
          ratingIcon: {
            type: "string",
            enum: ["STAR", "HEART", "THUMB_UP"],
          },
        },
        required: ["title", "type"],
        additionalProperties: false,
      },
    },
  },
  required: ["title", "questions"],
  additionalProperties: false,
};

const APPS_SCRIPT_CODE = `/**
 * Mobile Agent - Google Forms bridge.
 *
 * 1. Replace SHARED_TOKEN with a long random value.
 * 2. Deploy > New deployment > Web app.
 * 3. Execute as: Me. Who has access: Anyone.
 * 4. Put the /exec URL and the same token in the plugin's Secrets.
 */
const SHARED_TOKEN = 'PASTE_A_LONG_RANDOM_TOKEN_HERE';

function doGet() {
  return jsonResponse({
    ok: true,
    message: 'Google Forms bridge is running. POST JSON to this URL.',
  });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ ok: false, error: 'Empty request body.' });
    }

    const body = JSON.parse(e.postData.contents);
    if (!body || body.token !== SHARED_TOKEN) {
      return jsonResponse({ ok: false, error: 'Unauthorized.' });
    }

    if (body.action === 'ping') {
      return jsonResponse({ ok: true, message: 'Google Forms bridge is ready.' });
    }

    if (body.action === 'createForm' && body.form) {
      return jsonResponse({ ok: true, form: createForm(body.form) });
    }

    return jsonResponse({ ok: false, error: 'Unknown action.' });
  } catch (error) {
    return jsonResponse({
      ok: false,
      error: error && error.message ? error.message : String(error),
    });
  }
}

function jsonResponse(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

function createForm(input) {
  const title = String(input.title || '').trim();
  if (!title) throw new Error('Form title is required.');

  const publish = input.publish !== false;
  const form = FormApp.create(title, publish);

  if (input.description) {
    form.setDescription(String(input.description));
  }

  const questions = Array.isArray(input.questions) ? input.questions : [];
  for (let i = 0; i < questions.length; i += 1) {
    addQuestion(form, questions[i]);
  }

  if (publish) {
    form.setPublished(true);
    form.setAcceptingResponses(true);
  }

  const published = form.isPublished();

  return {
    id: form.getId(),
    title: form.getTitle(),
    editUrl: form.getEditUrl(),
    responderUrl: published ? form.getPublishedUrl() : '',
    published,
  };
}

function addQuestion(form, question) {
  const title = String(question.title || '').trim();
  if (!title) throw new Error('Every question needs a title.');

  const type = String(question.type || 'short_text');
  let item;

  if (type === 'short_text') {
    item = form.addTextItem();
  } else if (type === 'paragraph') {
    item = form.addParagraphTextItem();
  } else if (type === 'multiple_choice') {
    item = form.addMultipleChoiceItem();
    item.setChoiceValues(choiceValues(question));
  } else if (type === 'checkboxes') {
    item = form.addCheckboxItem();
    item.setChoiceValues(choiceValues(question));
  } else if (type === 'dropdown') {
    item = form.addListItem();
    item.setChoiceValues(choiceValues(question));
  } else if (type === 'scale') {
    item = form.addScaleItem();
    const low = Number(question.low) === 0 ? 0 : 1;
    const high = clamp(Math.round(numberOr(question.high, 5)), 3, 10);
    item.setBounds(low, high);
    item.setLabels(
      String(question.lowLabel || ''),
      String(question.highLabel || ''),
    );
  } else if (type === 'date') {
    item = form.addDateItem();
    if (question.includeYear === false) {
      item.setIncludesYear(false);
    }
  } else if (type === 'time') {
    item = form.addTimeItem();
  } else if (type === 'rating') {
    item = form.addRatingItem();
    item.setRatingScaleLevel(
      clamp(Math.round(numberOr(question.ratingScaleLevel, 5)), 3, 10),
    );
    const icon = String(question.ratingIcon || 'STAR');
    if (icon === 'HEART') {
      item.setRatingIcon(FormApp.RatingIconType.HEART);
    } else if (icon === 'THUMB_UP') {
      item.setRatingIcon(FormApp.RatingIconType.THUMB_UP);
    } else {
      item.setRatingIcon(FormApp.RatingIconType.STAR);
    }
  } else if (type === 'section') {
    item = form.addSectionHeaderItem();
  } else {
    throw new Error('Unsupported question type: ' + type);
  }

  item.setTitle(title);

  if (question.description && item.setHelpText) {
    item.setHelpText(String(question.description));
  }

  if (question.required === true && item.setRequired) {
    item.setRequired(true);
  }

  return item;
}

function choiceValues(question) {
  const options = Array.isArray(question.options) ? question.options : [];
  const values = options
    .map(function (option) {
      return String(option).trim();
    })
    .filter(function (value) {
      return Boolean(value);
    });

  if (values.length < 2) {
    throw new Error('Choice questions need at least two options.');
  }

  return values;
}

function numberOr(value, fallback) {
  const number = Number(value);
  return isFinite(number) ? number : fallback;
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}
`;

const SETUP_INSTRUCTIONS = [
  "1. Open https://script.google.com and create a new project.",
  '2. Replace Code.gs with the code from the "Show Apps Script code" action.',
  "3. Replace PASTE_A_LONG_RANDOM_TOKEN_HERE with a long random token (for example, `openssl rand -hex 32`, or a long password-manager value).",
  "4. Click Deploy > New deployment > Web app.",
  "5. Set Execute as: Me and Who has access: Anyone. Deploy and authorize.",
  "6. Copy the Web app URL (it ends with /exec).",
  "7. In Mobile Agent, open Settings > Plugins > Google Forms > Secrets and set:",
  "   GOOGLE_APPS_SCRIPT_URL = the /exec URL",
  "   GOOGLE_APPS_SCRIPT_TOKEN = the same token",
  '8. Run "Check Google Forms connection".',
  "",
  "Why Anyone: the app calls the Web app without a Google sign-in. The shared token is the only protection, so keep it long and private. Anyone who has both the URL and the token can create forms in your Google account.",
].join("\n");

function requiredText(value, label, maxLength) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${label} is required.`);
  }

  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new Error(`${label} must be at most ${maxLength} characters.`);
  }

  return trimmed;
}

function optionalText(value, label, maxLength) {
  if (value === undefined || value === null || value === "") return undefined;

  if (typeof value !== "string") {
    throw new Error(`${label} must be a string.`);
  }

  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > maxLength) {
    throw new Error(`${label} must be at most ${maxLength} characters.`);
  }

  return trimmed;
}

function normalizeQuestion(value, index) {
  const label = `questions[${index}]`;

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }

  const type = typeof value.type === "string" ? value.type.trim() : "";
  if (!QUESTION_TYPES.includes(type)) {
    throw new Error(
      `${label}.type must be one of: ${QUESTION_TYPES.join(", ")}.`,
    );
  }

  const question = {
    title: requiredText(value.title, `${label}.title`, 300),
    type,
  };

  const description = optionalText(
    value.description,
    `${label}.description`,
    1000,
  );
  if (description) question.description = description;
  if (value.required === true) question.required = true;

  if (
    type === "multiple_choice" ||
    type === "checkboxes" ||
    type === "dropdown"
  ) {
    if (!Array.isArray(value.options)) {
      throw new Error(
        `${label}.options must be an array of at least two choices.`,
      );
    }

    const options = [];
    for (const option of value.options) {
      const choice = optionalText(option, `${label}.options[]`, 200);
      if (choice && !options.includes(choice)) options.push(choice);
    }

    if (options.length < 2) {
      throw new Error(
        `${label}.options must contain at least two distinct choices.`,
      );
    }
    if (options.length > 50) {
      throw new Error(`${label}.options must contain at most 50 choices.`);
    }

    question.options = options;
  }

  if (type === "scale") {
    question.low = Number(value.low) === 0 ? 0 : 1;
    const high = Number(value.high);
    question.high = Number.isFinite(high)
      ? Math.max(3, Math.min(10, Math.round(high)))
      : 5;

    const lowLabel = optionalText(value.lowLabel, `${label}.lowLabel`, 200);
    const highLabel = optionalText(value.highLabel, `${label}.highLabel`, 200);
    if (lowLabel) question.lowLabel = lowLabel;
    if (highLabel) question.highLabel = highLabel;
  }

  if (type === "date" && value.includeYear === false) {
    question.includeYear = false;
  }

  if (type === "rating") {
    const level = Number(value.ratingScaleLevel);
    question.ratingScaleLevel = Number.isFinite(level)
      ? Math.max(3, Math.min(10, Math.round(level)))
      : 5;

    const icon =
      typeof value.ratingIcon === "string" ? value.ratingIcon.trim() : "STAR";
    question.ratingIcon = ["STAR", "HEART", "THUMB_UP"].includes(icon)
      ? icon
      : "STAR";
  }

  return question;
}

function buildForm(input) {
  const title = requiredText(input.title, "title", 300);
  const description = optionalText(input.description, "description", 2000);

  if (!Array.isArray(input.questions) || input.questions.length === 0) {
    throw new Error("questions must contain at least one question.");
  }
  if (input.questions.length > 50) {
    throw new Error("questions must contain at most 50 questions.");
  }

  return {
    title,
    ...(description ? { description } : {}),
    publish: input.publish !== false,
    questions: input.questions.map(normalizeQuestion),
  };
}

async function readBridgeConfig(api) {
  const [rawUrl, rawToken] = await Promise.all([
    api.secrets.get(SCRIPT_URL_SECRET),
    api.secrets.get(SCRIPT_TOKEN_SECRET),
  ]);

  const url = (rawUrl || "").trim();
  const token = (rawToken || "").trim();

  if (!url) {
    throw new Error(
      `Missing ${SCRIPT_URL_SECRET}. Run the "Set up Google Forms" action, then add the Apps Script Web app URL in Settings > Plugins > Google Forms > Secrets.`,
    );
  }
  if (!/^https:\/\//i.test(url)) {
    throw new Error(`${SCRIPT_URL_SECRET} must be an HTTPS URL.`);
  }
  if (!token) {
    throw new Error(
      `Missing ${SCRIPT_TOKEN_SECRET}. Add the same shared token used in the Apps Script code in Settings > Plugins > Google Forms > Secrets.`,
    );
  }

  return { url, token };
}

async function callBridge(api, payload) {
  const { url, token } = await readBridgeConfig(api);

  // text/plain keeps this a CORS "simple request" on Expo web; Apps Script
  // still delivers the raw body through e.postData.contents.
  const response = await api.fetch(url, {
    method: "POST",
    headers: { "content-type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ token, ...payload }),
  });

  const raw = await response.text();
  let data;

  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    throw new Error(
      "The Apps Script URL returned non-JSON. Make sure it is deployed as a Web app with access set to Anyone and the URL ends with /exec.",
    );
  }

  if (!response.ok) {
    throw new Error(`Apps Script request failed with HTTP ${response.status}.`);
  }

  if (!data || data.ok !== true) {
    throw new Error(
      data && typeof data.error === "string"
        ? data.error
        : "Apps Script returned an unexpected response.",
    );
  }

  return data;
}

async function createGoogleForm(api, input, context) {
  context?.metadata?.({ title: "Creating Google Form..." });

  const form = buildForm(input);
  const data = await callBridge(api, { action: "createForm", form });
  const created = data.form;

  if (!created || typeof created !== "object") {
    throw new Error("Apps Script did not return the created form.");
  }

  return created;
}

function formatCreatedForm(form) {
  const lines = [`Created Google Form "${form.title || "Untitled"}".`];
  if (form.editUrl) lines.push(`Edit: ${form.editUrl}`);
  if (form.responderUrl) lines.push(`Respond: ${form.responderUrl}`);
  lines.push(`Published: ${form.published ? "yes" : "no"}`);
  return lines.join("\n");
}

module.exports = {
  async setup(api) {
    return {
      system: [
        "The Google Forms plugin is active. Use createGoogleForm whenever the user asks to create a form, survey, questionnaire, or quiz. Never ask the user to paste the Apps Script token into chat; direct them to Settings > Plugins > Google Forms > Secrets. If the plugin reports missing configuration, tell the user to run the \"Set up Google Forms\" action.",
      ],
      tool: {
        createGoogleForm: {
          description:
            "Create a Google Form in the user's Google account. Supports short_text, paragraph, multiple_choice, checkboxes, dropdown, scale, date, time, rating, and section questions. The plugin must be configured with a Google Apps Script Web app URL and shared token; if it is not, tell the user to run the plugin's \"Set up Google Forms\" action.",
          inputSchema: FORM_INPUT_SCHEMA,
          mutating: true,
          output: "both",
          timeoutMs: 120000,
          async execute(input, context) {
            const form = await createGoogleForm(api, input, context);

            return {
              title: "Google Form created",
              output: formatCreatedForm(form),
              metadata: {
                formId: form.id,
                editUrl: form.editUrl,
                responderUrl: form.responderUrl,
                published: form.published,
              },
            };
          },
        },
      },
      action: {
        createForm: {
          title: "Create a Google Form",
          description:
            "Create a Google Form from a title and a list of questions.",
          inputSchema: FORM_INPUT_SCHEMA,
          mutating: true,
          output: "both",
          timeoutMs: 120000,
          async run(input, context) {
            const form = await createGoogleForm(api, input, context);

            return {
              title: "Google Form created",
              output: formatCreatedForm(form),
              metadata: {
                formId: form.id,
                editUrl: form.editUrl,
                responderUrl: form.responderUrl,
                published: form.published,
              },
            };
          },
        },
        setup: {
          title: "Set up Google Forms",
          description:
            "Show the steps to deploy the Google Apps Script bridge and configure its secrets.",
          output: "user",
          async run() {
            return {
              title: "Set up Google Forms",
              output: SETUP_INSTRUCTIONS,
            };
          },
        },
        appsScript: {
          title: "Show Apps Script code",
          description:
            "Show the Google Apps Script code to paste into script.google.com.",
          output: "user",
          async run() {
            return {
              title: "Google Forms Apps Script code",
              output: `Paste this into a new Apps Script project, replace the token, then deploy it as a Web app:\n\n\`\`\`javascript\n${APPS_SCRIPT_CODE}\`\`\``,
            };
          },
        },
        checkConnection: {
          title: "Check Google Forms connection",
          description:
            "Verify that the Apps Script URL and shared token are working.",
          output: "both",
          async run() {
            const data = await callBridge(api, { action: "ping" });

            return {
              title: "Google Forms connection OK",
              output:
                typeof data.message === "string"
                  ? data.message
                  : "Connected to the Apps Script bridge.",
            };
          },
        },
      },
    };
  },
};
