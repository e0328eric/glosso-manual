; Function-like constructs introduce parameter scopes.
[
  (function_declaration)
  (lambda_expression)
  (block)
  (for_statement)
  (for_expression)
  (pattern_arm)
  (pattern_case_clause)
  (pattern_quote_expression)
  (code_expression)
] @local.scope

; Parameters
; Module parameters are definitions in the source-file scope, including defaults.
(module_parameter
  name: (identifier) @local.definition)
(receiver_parameter
  (self_expression) @local.definition)
(parameter
  name: (binding_list [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @local.definition))
(parameter
  name: [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @local.definition)
(comptime_parameter
  name: (binding_list [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @local.definition))
(lambda_parameter
  name: (identifier) @local.definition)

; Local bindings prevent a same-named outer parameter from leaking through a
; shadowing declaration.
(variable_declaration
  name: (binding_list [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @local.definition))
(for_statement
  name: (identifier) @local.definition)
(for_statement
  index: (identifier) @local.definition)
(for_expression
  name: (identifier) @local.definition)
(for_expression
  index: (identifier) @local.definition)

; Pattern bindings. A pattern is an expression in this grammar, so these are
; the shapes that bind for certain: a bare name tested, bound or quoted by
; `#pattern`, `?name` and `*name`, `name @ p`, and a payload argument such as
; `.Some(x)`. A bare `case NAME;` is left out: it may name a constant.
(pattern_arm
  pattern: (identifier) @local.definition)
(pattern_binding_expression
  pattern: (identifier) @local.definition)
(pattern_quote_expression
  pattern: (identifier) @local.definition)
(pattern_arm
  pattern: (unary_expression
    argument: (identifier) @local.definition))
(pattern_binding_expression
  pattern: (unary_expression
    argument: (identifier) @local.definition))
(pattern_quote_expression
  pattern: (unary_expression
    argument: (identifier) @local.definition))
(pattern_case_clause
  value: (unary_expression
    argument: (identifier) @local.definition))
(pattern_arm
  pattern: (postfix_expression
    arguments: (argument_list (identifier) @local.definition)))
(pattern_binding_expression
  pattern: (postfix_expression
    arguments: (argument_list (identifier) @local.definition)))
(pattern_quote_expression
  pattern: (postfix_expression
    arguments: (argument_list (identifier) @local.definition)))
(pattern_case_clause
  value: (postfix_expression
    arguments: (argument_list (identifier) @local.definition)))
((pattern_arm
  pattern: (binary_expression
    left: (identifier) @local.definition
    operator: (operator) @_bind))
  (#eq? @_bind "@"))
((pattern_quote_expression
  pattern: (binary_expression
    left: (identifier) @local.definition
    operator: (operator) @_bind))
  (#eq? @_bind "@"))
((pattern_case_clause
  value: (binary_expression
    left: (identifier) @local.definition
    operator: (operator) @_bind))
  (#eq? @_bind "@"))

; Resolve value uses, keeping member names out of the local value namespace.
[
  (_expression/identifier)
  (_expression/code_splice_identifier)
  (_expression/non_hygienic_identifier)
  (self_expression)
] @local.reference

; A prefix operator's operand, and the operands read the same way, bypass the
; expression supertype.
(unary_expression
  argument: [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @local.reference)
(cast_expression
  value: [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @local.reference)
(run_expression
  value: [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @local.reference)
(range_expression
  end: [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @local.reference)
(constant_pattern
  value: [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @local.reference)

; Postfix bases bypass the expression supertype.
(postfix_expression
  object: [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @local.reference)
(postfix_expression
  function: [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @local.reference)
(postfix_expression
  argument: [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @local.reference)
(postfix_expression
  procedure: [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @local.reference)
(postfix_expression
  type: [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @local.reference)
(using_statement name: (identifier) @local.reference)
(asm_output_operand target: (identifier) @local.reference)
(structured_asm_output_operand target: (identifier) @local.reference)
