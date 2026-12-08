Files exist in two separate storage areas: the granted external folder and the app workspace.

Granted folder: {{folder}}.

The external folder is browsed with listDirectory using paths relative to the granted folder root.

The workspace is browsed with listFiles, which identifies workspace files by their file id.

To copy or move a file between the two areas, use exportWorkspaceFileToFolder or importFolderFileToWorkspace. Use mode "move" only when the user asked to move the file; otherwise keep the source with mode "copy".

Do not simulate a transfer by reading a file and writing its text elsewhere.
