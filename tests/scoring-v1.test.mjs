import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { isMealAnswers, isMealContext, QUESTIONNAIRE_V1, scoreMealV1 } from "../src/lib/scoring-v1.ts";

test("V1 keeps four ordered options for each of the three fixed questions", () => {
  assert.deepEqual(QUESTIONNAIRE_V1.questions.map(q => [q.id, q.weight]), [["taste", 50], ["value", 25], ["revisit", 25]]);
  for (const question of QUESTIONNAIRE_V1.questions) {
    assert.deepEqual(question.options.map(option => option.id), [1, 2, 3, 4]);
    assert.deepEqual(question.options.map(option => option.points), [10, 23, 37, 50]);
    for (const locale of ["zh", "en"]) {
      assert.equal(new Set(question.options.map(option => option.label[locale])).size, 4);
    }
  }
});

test("V1 rejects incomplete, extra and out-of-range answers", () => {
  assert(isMealAnswers({ taste: 1, value: 2, revisit: 4 }));
  assert(!isMealAnswers({ taste: 1, revisit: 4 }));
  assert(!isMealAnswers({ taste: 1, value: 2, revisit: 4, context: "work" }));
  assert(!isMealAnswers({ taste: "1", value: 2, revisit: 4 }));
  assert(!isMealAnswers({ taste: 5, value: 2, revisit: 4 }));
  assert(isMealContext("friends_family"));
  assert(!isMealContext("unknown"));
});

test("V1 score parity for all 64 combinations, including rounding and endpoints", () => {
  const points = [10, 23, 37, 50];
  for (let taste = 1; taste <= 4; taste++) {
    for (let value = 1; value <= 4; value++) {
      for (let revisit = 1; revisit <= 4; revisit++) {
        const expected = Math.round((2 * points[taste - 1] + points[value - 1] + points[revisit - 1]) / 4) / 10;
        assert.equal(scoreMealV1({ taste, value, revisit }), expected);
      }
    }
  }
  assert.equal(scoreMealV1({ taste: 1, value: 1, revisit: 1 }), 1);
  assert.equal(scoreMealV1({ taste: 4, value: 4, revisit: 4 }), 5);
  assert.equal(scoreMealV1({ taste: 4, value: 3, revisit: 2 }), 4);
});

test("the published database questionnaire and preview use the same bilingual snapshot", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261210000000_meal_reviews.sql", import.meta.url), "utf8");
  const json = sql.match(/\$questionnaire\$([\s\S]+?)\$questionnaire\$/)?.[1];
  assert(json);
  assert.deepEqual(JSON.parse(json), QUESTIONNAIRE_V1);
});
