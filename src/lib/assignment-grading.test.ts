import { describe, expect, it } from "vitest";
import { gradingSnapshot, validateGrades } from "./assignment-grading";

describe("Assignment grading", () => {
  const withFields = (customFields: unknown[]) => gradingSnapshot("Training grades", JSON.stringify({ customFields }));
  it("preserves result requirements and bounds and rejects false approvals", () => {
    const grading = withFields([{label:"Grade",type:"SCORE_1_10",required:true},{label:"Result",type:"PASS_FAIL",required:true}]);
    expect(() => validateGrades(grading, {"field-0":"11","field-1":"PASS"}, true)).toThrow("valid value for Grade");
    expect(() => validateGrades(grading, {"field-0":"8","field-1":"FAIL"}, true)).toThrow("did not pass");
    expect(validateGrades(grading, {"field-0":"8","field-1":"PASS",extra:"x"}, true)).toEqual({"field-0":"8","field-1":"PASS"});
    expect(validateGrades(grading, {"field-1":"FAIL"}, false)).toEqual({"field-1":"FAIL"});
  });
  it("supports written and CCF scores independently, including optional rubric fields", () => {
    const grading = gradingSnapshot("Custom", JSON.stringify({
      gradingConfig:{writtenTestEnabled:true,writtenTestPassPercent:80},
      customFields:[{label:"CCF",type:"PERCENT",required:false}],
    }));
    expect(() => validateGrades(grading,{writtenTest:"79"},true)).toThrow("did not pass");
    expect(() => validateGrades(grading,{},true)).toThrow("Enter Written test");
    expect(validateGrades(grading,{writtenTest:"80"},true)).toEqual({writtenTest:"80"});
  });
  it("retains letter grades and rejects a failing letter only for approval", () => {
    const grading = withFields([{label:"Letter",type:"LETTER_GRADE",required:true}]);
    expect(validateGrades(grading,{"field-0":"B+"},true)).toEqual({"field-0":"B+"});
    expect(() => validateGrades(grading,{"field-0":"F"},true)).toThrow("did not pass");
    expect(validateGrades(grading,{"field-0":"F"},false)).toEqual({"field-0":"F"});
  });
});
