# Memory and privacy

Open **Agent memory and tasks** to review, edit, disable or remove memories. Choose a scope when saving. Global memories apply to all requests. Related-request memories match words in the request. Project, application and folder memories require their named scope to appear in the request. Matching is local and uses a bounded list of up to 15 memories per request.

You can also say “Remember that I prefer concise replies” or “Correction: use the quarterly template.” Explicit preferences default to global and corrections default to related requests. Review their scope in the memory panel. Screen contents, connector results and document contents are not automatically saved as memory.

Set retention in the same panel. Zero keeps memories indefinitely. A positive number deletes entries that have not been edited within that many days when retention is saved or Scold starts. Retention applies to memory records, including disabled ones. Task history, saved skills and meeting notes have separate controls and storage limits.

Memory is stored in the local agent state file. Its contents can be included in requests to your configured model when relevant. Avoid storing secrets. Memory provides context and never grants permission to perform an action.
