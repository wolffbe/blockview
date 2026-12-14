var users = null;
var currentUser = 0;
var contractAddress = null;
var contractABI = null;
var nodes = null;

function initializeData () {
  // Load all data from data.json
  data = $.ajax('data.json', {
    dataType: "json",
    async: false,
    success: function (data) {
      users = data["users"];
      contractAddress = data["contract_address"];
      contractABI = data["contract_ABI"];
      nodes = data["nodes"];
    },
  });
}


