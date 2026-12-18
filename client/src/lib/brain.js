export function fileData(file) {
  if (file.size > 5242880) throw Error('Choose a file up to 5 MiB.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(Error('Could not read this file.'));
    reader.readAsDataURL(file);
  });
}
