import { defineRule } from "@oxlint/plugins";

import type { ESTree } from "@oxlint/plugins";

type FunctionLike =
	| ESTree.ArrowFunctionExpression
	| ESTree.FunctionDeclaration
	| ESTree.FunctionExpression;

function soleCallExpression(fn: FunctionLike): ESTree.CallExpression | undefined {
	if (fn.body.type !== "BlockStatement") {
		return fn.body.type === "CallExpression" ? fn.body : undefined;
	}
	const [statement] = fn.body.body;
	if (fn.body.body.length !== 1 || statement === undefined) return undefined;
	if (statement.type === "ReturnStatement" && statement.argument?.type === "CallExpression") {
		return statement.argument;
	}
	if (statement.type === "ExpressionStatement" && statement.expression.type === "CallExpression") {
		return statement.expression;
	}
	return undefined;
}

/** True when every argument is the matching parameter, in the same order, untouched. */
function forwardsParametersUnchanged(fn: FunctionLike, call: ESTree.CallExpression): boolean {
	if (fn.params.length !== call.arguments.length) return false;
	return fn.params.every((parameter, index) => {
		const argument = call.arguments[index];
		return (
			parameter.type === "Identifier" &&
			argument?.type === "Identifier" &&
			argument.name === parameter.name
		);
	});
}

function calleeName(call: ESTree.CallExpression): string | undefined {
	if (call.callee.type === "Identifier") return call.callee.name;
	if (call.callee.type === "MemberExpression" && call.callee.property.type === "Identifier") {
		return call.callee.property.name;
	}
	return undefined;
}

function fnName(fn: FunctionLike, parent: ESTree.Node): string {
	if (fn.type === "FunctionDeclaration" && fn.id !== null) return fn.id.name;
	if (parent.type === "VariableDeclarator" && parent.id.type === "Identifier") return parent.id.name;
	if (parent.type === "MethodDefinition" && parent.key.type === "Identifier") return parent.key.name;
	if (parent.type === "Property" && parent.key.type === "Identifier") return parent.key.name;
	return "<anonymous>";
}

/**
 * Ban a function whose only job is calling another function with the exact
 * same arguments, in the same order, unchanged (no defaulting, currying,
 * renaming, reordering, or added logic). That function adds a name and a
 * call frame and nothing else; call the wrapped function directly, or
 * `export { original as alias }` if only the name needs to differ.
 */
export const noPurePassthroughFunctionRule = defineRule({
	meta: {
		type: "suggestion",
		docs: {
			description:
				"Disallow a function whose entire body is a single call to another function with the same arguments in the same order. Call the target directly instead of wrapping it.",
		},
		messages: {
			purePassthrough:
				"`{{name}}` only calls `{{target}}` with its own parameters, unchanged. Call `{{target}}` directly instead of wrapping it.",
		},
	},
	createOnce(context) {
		const check = (fn: FunctionLike, parent: ESTree.Node) => {
			const call = soleCallExpression(fn);
			if (call === undefined || !forwardsParametersUnchanged(fn, call)) return;
			const target = calleeName(call);
			if (target === undefined) return;
			context.report({
				node: fn,
				messageId: "purePassthrough",
				data: { name: fnName(fn, parent), target },
			});
		};

		return {
			FunctionDeclaration(node) {
				check(node, node);
			},
			"VariableDeclarator > ArrowFunctionExpression"(node: ESTree.ArrowFunctionExpression) {
				check(node, node.parent as ESTree.Node);
			},
			"VariableDeclarator > FunctionExpression"(node: ESTree.FunctionExpression) {
				check(node, node.parent as ESTree.Node);
			},
			"MethodDefinition > FunctionExpression"(node: ESTree.FunctionExpression) {
				check(node, node.parent as ESTree.Node);
			},
			"Property > ArrowFunctionExpression"(node: ESTree.ArrowFunctionExpression) {
				check(node, node.parent as ESTree.Node);
			},
			"Property > FunctionExpression"(node: ESTree.FunctionExpression) {
				check(node, node.parent as ESTree.Node);
			},
		};
	},
});
