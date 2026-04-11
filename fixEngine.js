function buildFIX({ user, room, text, time }) {
  let fix = "";

  fix += "8=FIX.4.4|";
  fix += "35=MSG|";
  fix += `49=${user}|`;
  fix += `55=${room}|`;
  fix += `58=${text || ""}|`;
  fix += `60=${time}|`;

  return fix;
}

function parseFIX(message) {
  const parts = message.split("|");
  const result = {};

  for (const part of parts) {
    const [key, value] = part.split("=");
    if (key && value !== undefined) {
      result[key] = value;
    }
  }

  return result;
}

module.exports = {
  buildFIX,
  parseFIX
};