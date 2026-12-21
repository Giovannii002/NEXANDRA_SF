import { Refusal } from "./project.mjs";

export class UsageError extends Error {}

export const refuseIf = (problems) => {
	if (problems.length) throw new Refusal(problems);
};

// Sale con 0 si se hizo, 1 si se rechazó (con los motivos) y 2 si el comando está mal escrito.
export const runCli = (usage, action) => {
	try {
		console.log(action(process.argv.slice(2)));
	} catch (error) {
		if (error instanceof UsageError) {
			console.error(usage);
			process.exitCode = 2;
		} else if (error instanceof Refusal) {
			console.error(`Rechazado:\n${error.problems.map((problem) => `- ${problem}`).join("\n")}`);
			process.exitCode = 1;
		} else throw error;
	}
};
