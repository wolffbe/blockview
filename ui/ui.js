
function initializeUI() {

  // Global error handling, catches all exceptions
  window.onerror = function errorHandler(msg, url, line) {
    showMsg(msg);
  }


  setUser(currentUser);
  durationChanged();
  updateBalance();
  updateTable();

  setInterval(updateBalance, 1000);

  $("#btnUser0").click(function(){
    setUser(0);
    $('#login-modal').modal('hide');
  }); 
  
  $("#btnUser1").click(function(){
    setUser(1);
    $('#login-modal').modal('hide');
  }); 

  $("#refresh").click(function(){
    location.reload()
  }); 

  $("#duration").change(function () {
    durationChanged();
  });

  $("#custom_duration").change(function () {
    durationChanged();
  });

  $("#request_cleaning").click(function(){
    var seconds = getDurationInSeconds();
    var account = users[currentUser]["account"];

    var tx_hash = newJob(seconds, account);

    showMsg("Request transaction sent to the blockchain with transaction hash: " + tx_hash);

  });
}

function showMsg(text) {
  $('#msg-text').text(text);
  $('#msg-modal').modal('show');
}

function getUserByAddress(address) {
  for (var i = users.length - 1; i >= 0; i--) {
    if (users[i].address.toLowerCase() == address.toLowerCase()) {
      return users[i];
    }
  }

  throw "User not found: " + address
}

function getDurationInMinutes() {
  return getDurationInSeconds() / 60.0;
}

function getDurationInSeconds() {
  var durationInSeconds;
  if ($("#duration").val() == "custom") {
    return parseInt($("#custom_duration").val()) * 60;
  } else {
    return parseInt($("#duration").val());
  }
}

function durationChanged() {
  if ($("#duration").val() == "custom") {
    $("#custom_duration_container").show();
  } else {
    $("#custom_duration_container").hide();
  }

  var price = getPricePerMinute() * getDurationInMinutes();

  $("#current_price_group").show();
  $("#current_price").val(price.toFixed(2));
}

function updateTable() {
  var requests = getRequests(10);

  var table = $("#pendingTable > tbody")

  // Clear table
  table.html("");

  // Populate it again
  $.each(requests, function(i, d) {
    var id = d[4];
    var status = ["Pending", "Travelling", "Cleaning", "Charging", "Done"][d[1]];
    var seconds = d[2];
    var user = getUserByAddress(d[3])['name'];
    var date = new Date(d[0] * 1000);
    table.append("<tr><td>" + id + "</td><td>" + seconds + " Seconds</td><td>" + status + "</td><td>" + user + "</td><td>" + date + "</td></tr>");
  });
}

function updateBalance() {
  $(".balance").text(getBalance(users[currentUser]["address"]).toFixed(2))
}

function setUser(id) {
  currentUser = id;
  $(".username").text(users[currentUser]["name"]) 
  updateBalance();
}

function initializeScrolling() {
  // Add smooth scrolling to all links in navbar + footer link
  $(".navbar a, footer a[href='#myPage'], .container-fluid a").on('click', function(event) {
    // Make sure this.hash has a value before overriding default behavior
    if (this.hash !== "") {
      // Prevent default anchor click behavior
      event.preventDefault();

      // Store hash
      var hash = this.hash;

      // Using jQuery's animate() method to add smooth page scroll
      // The optional number (900) specifies the number of milliseconds it takes to scroll to the specified area
      $('html, body').animate({
        scrollTop: $(hash).offset().top
      }, 900, function(){
   
        // Add hash (#) to URL when done scrolling (default click behavior)
        window.location.hash = hash;
      });
    } // End if
  });
  
  $(window).scroll(function() {
    $(".slideanim").each(function(){
      var pos = $(this).offset().top;

      var winTop = $(window).scrollTop();
        if (pos < winTop + 600) {
          $(this).addClass("slide");
        }
    });
  });
}

$(document).ready(function(){
  initializeScrolling();
  initializeData();
  initializeBlockchain();
  initializeUI();
})

