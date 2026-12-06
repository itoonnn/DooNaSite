import { test } from "node:test";
import assert from "node:assert/strict";
import { missingNumbers, numbersIn, sameNumbers } from "../lib/numbers.ts";

// Real outputs from Google Translate Basic (6 Dec 2026) for the same site sentence.
const km = "ចាក់បេតុងគ្រឹះ F1 ដល់ F4 ចំនួន 3.5 m3 កម្មករ 6 នាក់ ថ្ងៃស្អែកចងដែកសសរជាន់ទី 2";
const en = "Poured concrete for footings F1 to F4, 3.5 m3, 6 workers. Tomorrow: tie rebar for level 2 columns.";
const kmThai = "เทคอนกรีตสำหรับฐานรากชั้น F1 ถึง F4 ปริมาณ 3.5 ลูกบาศก์เมตร คนงาน 6 คน พรุ่งนี้จะทำการผูกเสาชั้นสอง";
const enThai = "เทคอนกรีตสำหรับฐานรากชั้น F1 ถึง F4 ปริมาณ 3.5 ลูกบาศก์เมตร คนงาน 6 คน พรุ่งนี้: ผูกเหล็กเสริมสำหรับเสาชั้น 2";

test("unit exponents and spelled-out floors are not reported as changed numbers", () => {
  assert.ok(sameNumbers(km, kmThai));
  assert.ok(sameNumbers(en, enThai));
  assert.deepEqual(missingNumbers(km, kmThai), []);
  assert.ok(sameNumbers("พื้น 20 m² ชั้นที่สาม", "พื้น 20 ตารางเมตร ชั้น 3"));
  assert.ok(sameNumbers("ถุง 4 ลบ.ม. 2 คิว", "4 bags 2 cubes"));
});

test("a changed or dropped quantity is still caught", () => {
  assert.equal(sameNumbers(km, kmThai.replace("3.5", "35")), false);
  assert.deepEqual(missingNumbers(km, kmThai.replace("คนงาน 6 คน", "คนงานหลายคน")), ["6"]);
  assert.equal(sameNumbers("ชั้น 2", "ชั้นสาม"), false);
  // Grid labels keep their digits: F3 is not a unit exponent.
  assert.deepEqual(numbersIn("F3 ถึง C2"), ["2", "3"]);
  // Bare number words inside other words are not counted.
  assert.deepEqual(numbersIn("เหล็กสี่เหลี่ยม 12 เส้น"), ["12"]);
  // Native digits are compared with Arabic digits.
  assert.ok(sameNumbers("៣.៥ m3", "3.5 ลูกบาศก์เมตร"));
});
