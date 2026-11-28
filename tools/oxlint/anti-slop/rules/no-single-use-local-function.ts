import { defineRule } from "@oxlint/plugins";

import type { ESTree, Scope } from "@oxlint/plugins";

type NamedFunctionOwner =
	| ESTree.FunctionDeclaration
	| ESTree.MethodDefinition
	| ESTree.PropertyDefinition
	| ESTree.VariableDeclarator;

function ownerName(node: ESTree.Node): string | undefined {
	if (node.type === "FunctionDeclaration" && node.id !== null) return node.id.name;
	if (node.type === "MethodDefinition" && node.key.type === "Identifier") return node.key.name;
	if (
		node.type === "PropertyDefinition" &&
		node.key.type === "Identifier" &&
		(node.value?.type === "FunctionExpression" || node.value?.type === "ArrowFunctionExpression")
	) {
		return node.key.name;
	}
	if (
		node.type === "VariableDeclarator" &&
		node.id.type === "Identifier" &&
		(node.init?.type === "FunctionExpression" || node.init?.type === "ArrowFunctionExpression")
	) {
		return node.id.name;
	}
	return undefined;
}

function isSingleLineBody(node: ESTree.Node): boolean {
	const line = (n: ESTree.Node) => n.loc?.start.line ?? -1;
	return line(node) === (node.loc?.end.line ?? -2);
}

/**
 * Ban private helper functions/methods with exactly one call site in the same
 * file, when the helper body is itself a single short statement (a wrapper
 * around one expression). Inline the check at the call site instead. Real
 * multi-line logic, and anything with 2+ call sites, is unaffected.
 */
export const noSingleUseLocalFunctionRule = defineRule({
	meta: {
		type: "suggestion",
		docs: {
			description:
				"Disallow extracting a single-call-site, single-statement check into its own named function or method. Inline it at the call site; only extract real, multi-site, or multi-statement logic.",
		},
		messages: {
			singleUseLocalFunction:
				"`{{name}}` is a single-statement helper with exactly one call site in this file. Inline it at that call site instead of naming a wrapper around it.",
		},
	},
	createOnce(context) {
		const candidates: { name: string; owner: NamedFunctionOwner; scope: Scope }[] = [];

		const registerCandidate = (node: NamedFunctionOwner) => {
			const name = ownerName(node);
			if (name === undefined) return;
			const body =
				node.type === "VariableDeclarator"
					? node.init
					: node.type === "PropertyDefinition"
						? node.value
						: node.value;
			if (body === null || body === undefined || body.type === "ArrayExpression") return;
			const fnBody = "body" in body ? body.body : undefined;
			if (fnBody === undefined) return;
			// Block body with exactly one statement, or a direct arrow expression body.
			const isSingleStatement =
				fnBody.type === "BlockStatement" ? fnBody.body.length === 1 : true;
			if (!isSingleStatement || !isSingleLineBody(fnBody)) return;
			candidates.push({ name, owner: node, scope: context.sourceCode.getScope(node) });
		};

		return {
			FunctionDeclaration(node) {
				if (node.id !== null) registerCandidate(node);
			},
			MethodDefinition(node) {
				if (node.kind === "method") registerCandidate(node);
			},
			PropertyDefinition: registerCandidate,
			VariableDeclarator: registerCandidate,
			"Program:exit"() {
				for (const { name, owner, scope } of candidates) {
					const variable = scope.variables.find((v) => v.name === name);
					const references = variable?.references.filter((r) => !r.init) ?? [];
					if (references.length === 1) {
						context.report({ node: owner, messageId: "singleUseLocalFunction", data: { name } });
					}
				}
			},
		};
	},
});
