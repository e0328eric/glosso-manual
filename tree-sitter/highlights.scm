[
  "if"
  "ifx"
  "else"
  "case"
  "while"
  "for"
  "return"
  "break"
  "continue"
  "struct"
  "union"
  "enum"
  "enum_flags"
  "using"
  "noalias"
  "const"
  "volatile"
  "defer"
  "where"
  "cast"
  "acast"
  "typeclass"
  "instance"
  "distinct"
] @keyword

(cast_modifier) @keyword

(caller_return_statement "`return" @keyword)
(caller_defer_statement "`defer" @keyword)

[
  "#comptime"
  "#lazy"
  "#import"
  "#export"
  "#module_params"
  "#thread_local"
  "#library"
  "#fn_ptr"
  "#callconv"
  "#as"
  "#empty"
  "#raw"
  "#aos"
  "#soa"
  "#operator"
  "#expand"
  "#magic"
  "#foreign"
  "#c_call"
  "#packed"
  "#align"
  "#link_section"
  "#no_context"
  "#dump"
  "#must"
  "#returns_twice"
  "#inline"
  "#bytes"
  "#asm"
  "#push_context"
  "#push_allocator"
  "#temp_scope"
  "#if"
  "#insert"
  "#compile_error"
  "#pattern"
  "#try"
  "#minimal"
  "#falling"
  "#code"
  "#string"
  "#simd"
  "#matrix"
  "#enable"
  "#disable"
  "#derive"
  "#assert"
  "#capture"
  "#forall"
  "#concept"
  "#require"
] @attribute

(from_directive) @attribute
(comptime_modifier) @attribute
(mutable_directive) @attribute
(partial_directive) @attribute
(variable_attribute_directive) @attribute

(comment) @comment
(string_literal) @string
(c_string_literal) @string
(byte_string_literal) @string
(multiline_string_line) @string
(char_literal) @character
(integer_literal) @number
(float_literal) @number.float
(boolean_literal) @boolean
(null_literal) @constant.builtin
(label_none_literal) @constant.builtin
(context_expression) @constant.builtin
(source_location_expression) @constant.builtin
(caller_location_expression) @constant.builtin
(context_type) @type.builtin
(self_type) @type.builtin
(never_type) @type.builtin
(self_expression) @variable.builtin

; Give every identifier a baseline capture first. Context-specific captures below
; must come later so clients that resolve overlapping captures by query order do
; not paint functions, parameters, properties, and types as plain variables.
(identifier) @variable
(code_splice_identifier) @variable
(non_hygienic_identifier) @variable
(label) @label
(quoted_operator) @operator
(operator) @operator
(prefix_operator) @operator
(assignment_operator) @operator
(for_pointer_binder) @operator
(suffix_operator) @operator
(range_operator) @operator
(constant_pattern_operator) @operator
(try_operator) @operator
(pattern_rest) @operator
(postfix_expression [".*" ".&" ".&!"] @operator)
(enum_variant "-" @operator)
(union_field "-" @operator)

; Types
(named_type [
  (identifier)
  (code_splice_identifier)
] @type)
; Every part of `Kit.Table(s64)` and `Walk(Row).Item`; the arguments have nodes
; of their own.
(generic_type [
  (identifier)
  (code_splice_identifier)
] @type)
(generic_type_variable
  name: (identifier) @type)
(refined_binder) @type
(forall_binder
  name: (identifier) @type)
(type_header_parameter
  name: (identifier) @type)
(instance_declaration
  class: (identifier) @type)
(derive_directive (identifier) @type)
(variadic_constraint (identifier) @type)
(calling_convention
  name: (identifier) @constant)

; A type written where a value goes is an expression; these positions still
; name a type: a bracket type's element and the type of a typed literal.
(array_type
  element: [
    (identifier)
    (code_splice_identifier)
  ] @type)
(many_pointer_type
  element: [
    (identifier)
    (code_splice_identifier)
  ] @type)
(postfix_expression
  type: [
    (identifier)
    (code_splice_identifier)
  ] @type)

; Keep this list aligned with `parser_builtin_type_name` in ../glosso.
(
  [
    (named_type (identifier) @type.builtin)
    (generic_type name: (identifier) @type.builtin)
    (array_type element: (identifier) @type.builtin)
    (many_pointer_type element: (identifier) @type.builtin)
    (postfix_expression type: (identifier) @type.builtin)
    (argument_list (identifier) @type.builtin)
  ]
  (#any-of? @type.builtin
    "ssize" "usize" "rune" "bool"
    "str" "cstr" "str16" "cstr16"
    "type" "void" "any" "label"
    "Code" "Pattern" "Namespace" "Library" "Typeclass" "Macro"
    "s8" "s16" "s32" "s64" "s128"
    "u8" "u16" "u32" "u64" "u128"
    "f16" "f32" "f64" "f80" "f128"
    "c32" "c64" "c128" "c160" "c256"))
(simd_type
  name: (identifier) @type.builtin)

(named_declaration
  name: (declaration_name [
    (identifier)
    (code_splice_identifier)
  ] @type.definition)
  [
    (function_pointer_type_declaration)
    (typeclass_declaration)
    (distinct_type_declaration)
    (struct_declaration)
    (enum_flags_declaration)
    (enum_declaration)
    (union_declaration)
  ])
(nested_declaration
  name: (declaration_name [
    (identifier)
    (code_splice_identifier)
  ] @type.definition)
  [
    (function_pointer_type_declaration)
    (typeclass_declaration)
    (distinct_type_declaration)
    (struct_declaration)
    (enum_flags_declaration)
    (enum_declaration)
    (union_declaration)
  ])
(typeclass_associated_type
  name: (declaration_name [
    (identifier)
    (code_splice_identifier)
  ] @type.definition))
(instance_associated_type
  name: (declaration_name [
    (identifier)
    (code_splice_identifier)
  ] @type.definition))

; Parameters
(module_parameter name: (identifier) @variable.parameter)
(module_named_argument name: (identifier) @variable.parameter)
(named_argument name: (identifier) @variable.parameter)
(typeclass_parameter name: (identifier) @variable.parameter)
(lambda_parameter name: (identifier) @variable.parameter)
(parameter
  name: (binding_list [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @variable.parameter))
(parameter
  name: [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @variable.parameter)
(comptime_parameter
  name: (binding_list [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @variable.parameter))
(fn_ptr_parameter name: (identifier) @variable.parameter)
(function_type
  (type_element name: (identifier) @variable.parameter))
(structured_asm_input_operand name: (identifier) @variable.parameter)
(structured_asm_output_operand name: (identifier) @variable.parameter)

; Properties
(struct_field name: (identifier) @property)
(nested_field_default field: (identifier) @property)
(union_field name: (identifier) @property)
(enum_variant name: (identifier) @constant)
(struct_literal_field name: (identifier) @property)
(shorthand_member_expression field: (identifier) @property)
(postfix_expression field: (identifier) @property)
(nonlocal_label_suffix
  name: [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @label)

; Functions
(named_declaration
  name: (declaration_name [
    (identifier)
    (code_splice_identifier)
    (quoted_operator)
  ] @function)
  (function_declaration))
(nested_declaration
  name: (declaration_name [
    (identifier)
    (code_splice_identifier)
    (quoted_operator)
  ] @function)
  (function_declaration))
(typeclass_method_signature
  name: (declaration_name [
    (identifier)
    (code_splice_identifier)
    (quoted_operator)
  ] @function))
(instance_method
  name: (declaration_name [
    (identifier)
    (code_splice_identifier)
    (quoted_operator)
  ] @function))
(inherent_method
  name: (identifier) @function)
(postfix_expression
  function: [
    (identifier)
    (code_splice_identifier)
    (non_hygienic_identifier)
  ] @function.call)
(postfix_expression
  function: (postfix_expression
    field: [
      (identifier)
      (code_splice_identifier)
    ] @function.method.call))

; A `where` condition that applies a capitalized name constrains by a class.
((where_clause
  condition: (postfix_expression
    function: (identifier) @type))
  (#match? @type "^[A-Z]"))
((where_clause
  condition: (binary_expression
    [
      left: (postfix_expression function: (identifier) @type)
      right: (postfix_expression function: (identifier) @type)
    ]))
  (#match? @type "^[A-Z]"))

(library_modifier) @attribute
(import_modifier) @attribute
(inline_modifier) @attribute
(string_modifier) @attribute
(minimal_method (identifier) @function)
(asm_operand_direction) @keyword
(structured_asm_constraint_kind) @constant.builtin
(structured_asm_operand_flag) @attribute
(structured_asm_clobber_kind) @constant.builtin
; Import lists name declarations of the imported module. Capitalized names
; are types, classes, or namespaces by convention.
((import_list (identifier) @type)
  (#match? @type "^[A-Z]"))
(import_member scope: (identifier) @type)
(import_member member: (identifier) @property)
((import_member member: (identifier) @type)
  (#match? @type "^[A-Z]"))
(expand_directive mode: (identifier) @attribute)
(operator_directive mode: (identifier) @attribute)
(feature_directive feature: (identifier) @attribute)
(region_audience ["unit" "to"] @attribute)
(insert_scope "scope" @attribute)
(operator_try_modifier "try" @attribute)
(operator_try_modifier target: (identifier) @type)
